package com.theclimbingnight.media.worker;

import com.theclimbingnight.media.worker.ProcessRunner.ProcessResult;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 업로드된 MP4를 공개용 H.264 MP4(긴 변 1280px 이하, 최대 30fps, GOP 2초, faststart)와 포스터·썸네일 WebP로 바꾼다.
 * <ol>
 * <li>검사(ffprobe): 영상 스트림 없음, 코덱이 h264·hevc가 아님, 길이 181초 초과, 한 변 4096px 초과면
 * {@link UnprocessableMediaException}(재시도 없이 실패).</li>
 * <li>인코딩: 디코딩·회전·축소·메타데이터 제거는 소프트웨어 필터로 하고, VAAPI를 쓸 수 있으면 인코딩만
 * {@code h264_vaapi}로 한다. VAAPI가 0이 아닌 코드나 예외(시간 초과 등)로 끝나면 같은 호출에서 libx264로 다시 한다
 * (인터럽트는 제외). 작업 연속 3번 VAAPI가
 * 실패하면 이 인스턴스(워커가 재시작될 때까지)는 VAAPI를 건너뛴다.</li>
 * <li>변환 결과 검사(ffprobe): 크기·길이를 변환본에서 읽는다.</li>
 * <li>포스터: 변환본의 {@code min(1초, 길이/2)} 프레임으로 {@link ImageTranscoder#posterFrames}.</li>
 * </ol>
 * 입력은 사용자가 올린 파일이라 형식을 {@code -f mov}로 고정하고 파일 프로토콜만 허용한다. 위치·기기 정보가 남지 않게
 * 컨테이너·스트림·챕터 메타데이터를 지우고, 프레임 사이드 데이터(회전 행렬 포함, autorotate가 이미 반영)도 지운다.
 */
public class VideoTranscoder {

	private static final Logger log = LoggerFactory.getLogger(VideoTranscoder.class);

	static final Path DEFAULT_VAAPI_DEVICE = Path.of("/dev/dri/renderD128");
	static final int LONG_SIDE = 1280;
	static final int MAX_SIDE = 4096;
	static final double MAX_DURATION_SECONDS = 181;
	static final int MAX_FPS = 30;
	/** 원본 fps를 모를 때의 GOP(30fps × 2초). */
	static final int DEFAULT_GOP = 60;
	static final int VAAPI_FAILURE_LIMIT = 3;
	private static final Set<String> ACCEPTED_CODECS = Set.of("h264", "hevc");
	private static final Duration ENCODE_BASE_TIMEOUT = Duration.ofSeconds(60);
	private static final String PROBE_ENTRIES =
			"format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate";

	private final ProcessRunner runner;
	private final Duration probeTimeout;
	private final boolean vaapiAvailable;
	private final Path vaapiDevice;
	private final ImageTranscoder posters;
	private final AtomicInteger vaapiFailures = new AtomicInteger();

	public VideoTranscoder(ProcessRunner runner, Duration probeTimeout, boolean vaapiAvailable) {
		this(runner, probeTimeout, vaapiAvailable, DEFAULT_VAAPI_DEVICE);
	}

	public VideoTranscoder(ProcessRunner runner, Duration probeTimeout, boolean vaapiAvailable, Path vaapiDevice) {
		this.runner = runner;
		this.probeTimeout = probeTimeout;
		this.vaapiAvailable = vaapiAvailable;
		this.vaapiDevice = vaapiDevice;
		this.posters = new ImageTranscoder(runner, probeTimeout);
	}

	public TranscodedVideo transcode(Path source, Path workDir) throws IOException {
		Probed input = probe(source, workDir.resolve("probe-in.json"), true);
		VideoProbe info = validate(input);
		Path video = workDir.resolve("v.mp4");
		encode(source, video, info, gop(input.frameRate()));

		Probed output = probe(video, workDir.resolve("probe-out.json"), false);
		if (!output.hasVideo() || output.duration() == null || output.width() <= 0 || output.height() <= 0) {
			throw new IllegalStateException("변환본 ffprobe 결과에 영상 크기·길이가 없음");
		}
		double posterAt = Math.min(1.0, output.duration() / 2);
		TranscodedImage poster = posters.posterFrames(video, posterAt, workDir);
		return new TranscodedVideo(video, poster.display(), poster.thumb(), output.width(), output.height(),
				(int) Math.round(output.duration() * 1000));
	}

	/** 영상 인코딩 한 번의 제한 시간: 60초 + 길이 × 2. */
	Duration encodeTimeout(double durationSeconds) {
		return ENCODE_BASE_TIMEOUT.plusMillis(Math.round(durationSeconds * 2000));
	}

	/**
	 * VAAPI 인코딩 한 번의 제한 시간: 60초 + 길이 × 1(하드웨어는 실시간보다 빠르다). 멈춘 VAAPI 시간 초과 뒤 소프트웨어로 다시 해도
	 * 오래 걸린 작업 되돌리기(15분) 안에 끝나게 한다(3분 영상이면 4분 + 7분).
	 */
	Duration vaapiEncodeTimeout(double durationSeconds) {
		return ENCODE_BASE_TIMEOUT.plusMillis(Math.round(durationSeconds * 1000));
	}

	/** 다음 작업에 VAAPI를 쓰는지. 장치 시험이 통과했고 연속 실패가 3번 미만이면 true. */
	boolean vaapiEnabled() {
		return vaapiAvailable && vaapiFailures.get() < VAAPI_FAILURE_LIMIT;
	}

	/** 가로가 길면 너비를, 세로가 길면 높이를 1280 이하 짝수로 맞추고 다른 변은 비율대로 짝수(-2)로 둔다. 키우지 않는다. */
	static String scale() {
		String limit = "trunc(min(" + LONG_SIDE + ",%s)/2)*2";
		return "scale='if(gte(iw,ih)," + limit.formatted("iw") + ",-2)':'if(gte(iw,ih),-2," + limit.formatted("ih")
				+ ")'";
	}

	/**
	 * VAAPI가 0이 아닌 코드로 끝나거나 예외(시간 초과 등)로 끝나면 연속 실패로 세고 같은 호출에서 소프트웨어로 다시 한다.
	 * 스레드가 인터럽트됐으면(종료 신호) 넘어가지 않고 예외를 그대로 올려, 작업을 되돌릴 수 있게 한다.
	 */
	private void encode(Path source, Path out, VideoProbe info, int gop) throws IOException {
		double duration = info.durationSeconds();
		if (vaapiEnabled()) {
			String failure;
			try {
				ProcessResult result = runner.run(command(source, out, info, gop, true), vaapiEncodeTimeout(duration));
				if (result.exitCode() == 0) {
					vaapiFailures.set(0);
					return;
				}
				failure = "종료 코드 " + result.exitCode() + ": " + result.stderrTail();
			} catch (IOException | RuntimeException e) {
				if (interrupted(e)) {
					throw e;
				}
				failure = "실행 실패: " + e.getMessage();
			}
			recordVaapiFailure(failure);
		}
		ProcessResult result = runner.run(command(source, out, info, gop, false), encodeTimeout(duration));
		if (result.exitCode() != 0) {
			throw new IllegalStateException("ffmpeg 종료 코드 " + result.exitCode() + ": " + result.stderrTail());
		}
	}

	private void recordVaapiFailure(String failure) {
		int failures = vaapiFailures.incrementAndGet();
		log.warn("VAAPI 인코딩 실패(연속 {}번), 소프트웨어로 다시 인코딩: {}", failures, failure);
		if (failures == VAAPI_FAILURE_LIMIT) {
			log.warn("VAAPI가 연속 {}번 실패해 워커가 재시작될 때까지 소프트웨어로만 인코딩한다", VAAPI_FAILURE_LIMIT);
		}
	}

	/** 인터럽트 표시가 켜져 있거나 원인 사슬에 InterruptedException이 있으면 종료 신호로 본다. */
	private static boolean interrupted(Throwable e) {
		if (Thread.currentThread().isInterrupted()) {
			return true;
		}
		for (Throwable cause = e; cause != null; cause = cause.getCause()) {
			if (cause instanceof InterruptedException) {
				return true;
			}
		}
		return false;
	}

	private List<String> command(Path source, Path out, VideoProbe info, int gop, boolean vaapi) {
		// -i 앞의 -threads 2는 디코더, 소프트웨어 출력 쪽의 -threads 2는 libx264 인코더 스레드를 제한한다.
		// 없으면 libx264가 NAS 코어 4개를 다 써서 다른 서비스 몫을 잡아먹는다. VAAPI 인코딩은 GPU라 출력 쪽은 두지 않는다.
		List<String> command = new ArrayList<>(List.of("ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "2"));
		if (vaapi) {
			command.addAll(List.of("-vaapi_device", vaapiDevice.toString()));
		}
		command.addAll(List.of("-protocol_whitelist", "file", "-f", "mov", "-i", source.toString(),
				"-map", "0:v:0", "-map", "0:a:0?", "-dn", "-sn", "-map_metadata", "-1", "-map_chapters", "-1"));
		String filter = scale() + "," + ImageTranscoder.STRIP_FRAME_METADATA;
		if (vaapi) {
			command.addAll(List.of("-vf", filter + ",format=nv12,hwupload", "-fpsmax", String.valueOf(MAX_FPS),
					"-c:v", "h264_vaapi", "-profile:v", "main", "-rc_mode", "VBR", "-b:v", "2500k", "-maxrate", "4000k"));
		} else {
			command.addAll(List.of("-vf", filter, "-fpsmax", String.valueOf(MAX_FPS), "-threads", "2",
					"-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-crf", "23",
					"-maxrate", "4000k", "-bufsize", "8000k", "-pix_fmt", "yuv420p"));
		}
		command.addAll(List.of("-g", String.valueOf(gop)));
		if (info.hasAudio()) {
			command.addAll(List.of("-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"));
		}
		command.addAll(List.of("-movflags", "+faststart", "-f", "mp4", out.toString()));
		return List.copyOf(command);
	}

	/** GOP 2초. fps는 -fpsmax와 같이 30에서 자르고, 모르면 60. */
	static int gop(double frameRate) {
		if (!(frameRate > 0)) {
			return DEFAULT_GOP;
		}
		return (int) Math.round(Math.min(frameRate, MAX_FPS)) * 2;
	}

	private static VideoProbe validate(Probed probe) {
		if (!probe.hasVideo()) {
			throw new UnprocessableMediaException("영상 스트림이 없음");
		}
		if (probe.duration() == null) {
			throw new UnprocessableMediaException("영상 길이를 알 수 없음");
		}
		if (probe.duration() > MAX_DURATION_SECONDS) {
			throw new UnprocessableMediaException("영상이 " + MAX_DURATION_SECONDS + "초보다 김: " + probe.duration());
		}
		if (!ACCEPTED_CODECS.contains(probe.codec())) {
			throw new UnprocessableMediaException("지원하지 않는 영상 코덱: " + probe.codec());
		}
		if (probe.width() <= 0 || probe.height() <= 0) {
			throw new UnprocessableMediaException("영상 크기를 알 수 없음");
		}
		if (probe.width() > MAX_SIDE || probe.height() > MAX_SIDE) {
			throw new UnprocessableMediaException("영상 한 변이 " + MAX_SIDE + "px보다 큼: " + probe.width() + "x"
					+ probe.height());
		}
		return new VideoProbe(probe.duration(), probe.codec(), probe.width(), probe.height(), probe.hasAudio());
	}

	/**
	 * 업로드 파일(upload=true)을 ffprobe가 읽지 못하면 다시 해도 같으므로 처리할 수 없는 영상으로 본다. 변환본을 읽지 못하면
	 * 워커 쪽 문제라 재시도할 수 있는 예외다.
	 */
	private Probed probe(Path file, Path out, boolean upload) throws IOException {
		List<String> command = List.of("ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
				"-show_entries", PROBE_ENTRIES, "-of", "json", "-o", out.toString(), file.toString());
		ProcessResult result = runner.run(command, probeTimeout);
		if (result.exitCode() != 0) {
			String message = "ffprobe가 영상을 읽지 못함(종료 코드 " + result.exitCode() + "): " + result.stderrTail();
			throw upload ? new UnprocessableMediaException(message) : new IllegalStateException(message);
		}
		try {
			return parse(JsonMapper.shared().readTree(Files.readString(out)));
		} catch (JacksonException e) {
			String message = "ffprobe 출력 형식 오류: " + e.getOriginalMessage();
			throw upload ? new UnprocessableMediaException(message) : new IllegalStateException(message);
		}
	}

	/** 첫 영상 스트림(없으면 hasVideo=false)과 소리 스트림 유무. duration은 숫자가 아니면 null. */
	private record Probed(boolean hasVideo, String codec, int width, int height, double frameRate, boolean hasAudio,
			Double duration) {
	}

	private static Probed parse(JsonNode root) {
		JsonNode video = null;
		boolean audio = false;
		for (JsonNode stream : root.path("streams").values()) {
			String type = stream.path("codec_type").asString("");
			if (type.equals("video") && video == null) {
				video = stream;
			} else if (type.equals("audio")) {
				audio = true;
			}
		}
		Double duration = number(root.path("format").path("duration").asString(""));
		if (video == null) {
			return new Probed(false, null, 0, 0, Double.NaN, audio, duration);
		}
		double frameRate = rate(video.path("avg_frame_rate").asString(""));
		if (!(frameRate > 0)) {
			frameRate = rate(video.path("r_frame_rate").asString(""));
		}
		return new Probed(true, video.path("codec_name").asString(""), video.path("width").asInt(0),
				video.path("height").asInt(0), frameRate, audio, duration);
	}

	private static Double number(String text) {
		try {
			double value = Double.parseDouble(text);
			return Double.isFinite(value) && value >= 0 ? value : null;
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/** "30000/1001" 같은 분수. 분모가 0이거나 형식이 다르면 NaN. */
	private static double rate(String text) {
		int slash = text.indexOf('/');
		Double num = number(slash < 0 ? text : text.substring(0, slash));
		Double den = slash < 0 ? Double.valueOf(1) : number(text.substring(slash + 1));
		if (num == null || den == null || den == 0) {
			return Double.NaN;
		}
		return num / den;
	}
}
