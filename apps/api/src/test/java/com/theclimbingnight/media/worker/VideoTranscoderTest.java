package com.theclimbingnight.media.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class VideoTranscoderTest {

	private static final Duration PROBE_TIMEOUT = Duration.ofSeconds(30);

	@TempDir Path workDir;

	private FakeRunner runner;
	private Path source;

	@org.junit.jupiter.api.AfterEach
	void clearInterrupt() {
		Thread.interrupted();
	}

	@BeforeEach
	void setUp() {
		runner = new FakeRunner();
		source = workDir.resolve("source.mp4");
	}

	/** ffprobe JSON. codec이 null이면 영상 스트림이 없고, duration이 null이면 format.duration이 없다. */
	private static String probeJson(String duration, String codec, int width, int height, boolean audio,
			String frameRate) {
		List<String> streams = new ArrayList<>();
		if (codec != null) {
			streams.add("{\"codec_name\":\"" + codec + "\",\"codec_type\":\"video\",\"width\":" + width
					+ ",\"height\":" + height + ",\"r_frame_rate\":\"" + frameRate + "\",\"avg_frame_rate\":\""
					+ frameRate + "\"}");
		}
		if (audio) {
			streams.add("{\"codec_name\":\"aac\",\"codec_type\":\"audio\",\"r_frame_rate\":\"0/0\","
					+ "\"avg_frame_rate\":\"0/0\"}");
		}
		String format = duration == null ? "{}" : "{\"duration\":\"" + duration + "\"}";
		return "{\"streams\":[" + String.join(",", streams) + "],\"format\":" + format + "}";
	}

	private static String probeJson(String duration) {
		return probeJson(duration, "h264", 1280, 720, true, "30/1");
	}

	/**
	 * 명령을 기록한다. ffprobe는 -o 경로에 정해 둔 출력을 쓴다(입력 검사·변환본 검사는 JSON, 포스터 크기는 WxH).
	 * 인코딩 명령의 종료 코드는 vaapiExits·softwareExits에서 차례로 꺼내고, 비면 0이다.
	 */
	private static final class FakeRunner implements ProcessRunner {
		final List<List<String>> commands = new ArrayList<>();
		final List<Duration> timeouts = new ArrayList<>();
		final Deque<Integer> vaapiExits = new ArrayDeque<>();
		final Deque<Integer> softwareExits = new ArrayDeque<>();
		/** VAAPI 실행에서 던질 예외. 원인이 InterruptedException이면 FfmpegProcessRunner처럼 인터럽트 표시를 다시 켠다. */
		final Deque<RuntimeException> vaapiThrows = new ArrayDeque<>();
		String sourceProbe = probeJson("10.0");
		String outputProbe = probeJson("10.0");

		@Override
		public ProcessResult run(List<String> command, Duration timeout) throws java.io.IOException {
			commands.add(command);
			timeouts.add(timeout);
			String last = command.get(command.size() - 1);
			if (command.get(0).equals("ffprobe")) {
				Path out = Path.of(command.get(command.indexOf("-o") + 1));
				String body = last.endsWith("d.webp") ? "1080x608\n" : last.endsWith("v.mp4") ? outputProbe : sourceProbe;
				Files.writeString(out, body);
				return new ProcessResult(0, "");
			}
			if (command.contains("h264_vaapi")) {
				RuntimeException thrown = vaapiThrows.poll();
				if (thrown != null) {
					if (thrown.getCause() instanceof InterruptedException) {
						Thread.currentThread().interrupt();
					}
					throw thrown;
				}
				Integer exit = vaapiExits.poll();
				return new ProcessResult(exit == null ? 0 : exit, "vaapi stderr tail");
			}
			if (command.contains("libx264")) {
				Integer exit = softwareExits.poll();
				return new ProcessResult(exit == null ? 0 : exit, "x264 stderr tail");
			}
			return new ProcessResult(0, "");
		}

		List<List<String>> encodes() {
			return commands.stream().filter(c -> c.contains("-c:v") && (c.contains("h264_vaapi") || c.contains("libx264")))
					.toList();
		}

		List<String> posterDisplay() {
			return commands.stream().filter(c -> c.get(0).equals("ffmpeg") && c.get(c.size() - 1).endsWith("d.webp"))
					.findFirst().orElseThrow();
		}
	}

	private VideoTranscoder transcoder(boolean vaapi) {
		return new VideoTranscoder(runner, PROBE_TIMEOUT, vaapi);
	}

	@Test
	void 길이가_181초를_넘으면_처리할_수_없는_영상이다() {
		// given
		runner.sourceProbe = probeJson("181.5");

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(UnprocessableMediaException.class);
		assertThat(runner.encodes()).isEmpty();
	}

	@Test
	void 길이가_딱_181초면_변환한다() throws Exception {
		// given
		runner.sourceProbe = probeJson("181.0");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		assertThat(runner.encodes()).hasSize(1);
	}

	@Test
	void 길이를_알_수_없으면_처리할_수_없는_영상이다() {
		// given
		runner.sourceProbe = probeJson(null, "h264", 1280, 720, true, "30/1");

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(UnprocessableMediaException.class);
	}

	@Test
	void 영상_스트림이_없으면_처리할_수_없는_영상이다() {
		// given
		runner.sourceProbe = probeJson("10.0", null, 0, 0, true, "0/0");

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(UnprocessableMediaException.class);
	}

	@Test
	void 코덱이_VP9면_처리할_수_없는_영상이다() {
		// given
		runner.sourceProbe = probeJson("10.0", "vp9", 1280, 720, true, "30/1");

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(UnprocessableMediaException.class);
	}

	@Test
	void 한_변이_4096px을_넘으면_처리할_수_없는_영상이다() {
		// given
		runner.sourceProbe = probeJson("10.0", "h264", 2160, 4097, true, "30/1");

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(UnprocessableMediaException.class);
	}

	@Test
	void 한_변이_딱_4096px이면_변환한다() throws Exception {
		// given
		runner.sourceProbe = probeJson("10.0", "h264", 4096, 2160, true, "30/1");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		assertThat(runner.encodes()).hasSize(1);
	}

	@Test
	void 입력_검사는_mov로_고정하고_파일_프로토콜만_허용한다() throws Exception {
		// when
		transcoder(false).transcode(source, workDir);

		// then
		List<String> probe = runner.commands.get(0);
		assertThat(probe).startsWith("ffprobe").endsWith(source.toString());
		assertThat(probe).containsSequence("-protocol_whitelist", "file", "-f", "mov");
		assertThat(runner.timeouts.get(0)).isEqualTo(PROBE_TIMEOUT);
	}

	@Test
	void HEVC_입력은_인코딩까지_간다() throws Exception {
		// given
		runner.sourceProbe = probeJson("10.0", "hevc", 1920, 1080, true, "30/1");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		assertThat(runner.encodes()).hasSize(1);
	}

	@Test
	void VAAPI_명령은_소프트웨어_필터_뒤에_hwupload로_올린다() throws Exception {
		// when
		transcoder(true).transcode(source, workDir);

		// then
		List<String> command = runner.encodes().get(0);
		assertThat(command).startsWith("ffmpeg", "-nostdin");
		assertThat(command).containsSequence("-vaapi_device", "/dev/dri/renderD128");
		assertThat(command).containsSequence("-protocol_whitelist", "file", "-f", "mov", "-i", source.toString());
		assertThat(command).containsSequence("-threads", "2");
		assertThat(command).containsSequence("-map", "0:v:0", "-map", "0:a:0?", "-dn", "-sn", "-map_metadata", "-1",
				"-map_chapters", "-1");
		assertThat(command.get(command.indexOf("-vf") + 1))
				.isEqualTo(VideoTranscoder.scale() + ",sidedata=mode=delete,metadata=mode=delete,format=nv12,hwupload");
		assertThat(command).containsSequence("-c:v", "h264_vaapi", "-profile:v", "main", "-rc_mode", "VBR",
				"-b:v", "2500k", "-maxrate", "4000k");
		assertThat(command).containsSequence("-fpsmax", "30");
		assertThat(command).containsSequence("-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000");
		assertThat(command).containsSequence("-movflags", "+faststart");
		assertThat(command).endsWith(workDir.resolve("v.mp4").toString());
		assertThat(command).doesNotContain("libx264");
	}

	@Test
	void 축소는_긴_변_1280_이하로_키우지_않고_짝수로_맞춘다() {
		// then
		assertThat(VideoTranscoder.scale()).isEqualTo(
				"scale='if(gte(iw,ih),trunc(min(1280,iw)/2)*2,-2)':'if(gte(iw,ih),-2,trunc(min(1280,ih)/2)*2)'");
	}

	@Test
	void VAAPI가_실패하면_같은_호출에서_소프트웨어로_다시_인코딩한다() throws Exception {
		// given
		runner.vaapiExits.add(1);

		// when
		TranscodedVideo video = transcoder(true).transcode(source, workDir);

		// then
		List<List<String>> encodes = runner.encodes();
		assertThat(encodes).hasSize(2);
		assertThat(encodes.get(0)).contains("h264_vaapi");
		List<String> software = encodes.get(1);
		assertThat(software).containsSequence("-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main",
				"-crf", "23", "-maxrate", "4000k", "-bufsize", "8000k", "-pix_fmt", "yuv420p");
		assertThat(software).doesNotContain("-vaapi_device");
		assertThat(software.get(software.indexOf("-vf") + 1))
				.isEqualTo(VideoTranscoder.scale() + ",sidedata=mode=delete,metadata=mode=delete");
		assertThat(video.video()).isEqualTo(workDir.resolve("v.mp4"));
	}

	@Test
	void VAAPI가_세_작업_연속으로_실패하면_네_번째부터는_VAAPI를_쓰지_않는다() throws Exception {
		// given
		VideoTranscoder transcoder = transcoder(true);
		runner.vaapiExits.addAll(List.of(1, 1, 1));

		// when
		for (int i = 0; i < 3; i++) {
			transcoder.transcode(source, workDir);
		}
		runner.commands.clear();
		transcoder.transcode(source, workDir);

		// then
		assertThat(transcoder.vaapiEnabled()).isFalse();
		assertThat(runner.encodes()).hasSize(1);
		assertThat(runner.encodes().get(0)).contains("libx264").doesNotContain("h264_vaapi");
	}

	@Test
	void VAAPI가_중간에_한_번_성공하면_연속_실패_수가_0으로_돌아간다() throws Exception {
		// given: 실패 2번, 성공 1번, 실패 2번
		VideoTranscoder transcoder = transcoder(true);
		runner.vaapiExits.addAll(List.of(1, 1, 0, 1, 1));

		// when
		for (int i = 0; i < 5; i++) {
			transcoder.transcode(source, workDir);
		}
		runner.commands.clear();
		transcoder.transcode(source, workDir);

		// then
		assertThat(transcoder.vaapiEnabled()).isTrue();
		assertThat(runner.encodes().get(0)).contains("h264_vaapi");
	}

	@Test
	void VAAPI를_쓸_수_없으면_소프트웨어로만_인코딩한다() throws Exception {
		// when
		VideoTranscoder transcoder = transcoder(false);
		transcoder.transcode(source, workDir);

		// then
		assertThat(transcoder.vaapiEnabled()).isFalse();
		assertThat(runner.encodes()).hasSize(1);
		assertThat(runner.commands).noneMatch(c -> c.contains("h264_vaapi") || c.contains("-vaapi_device"));
	}

	@Test
	void 소프트웨어_인코딩도_실패하면_stderr_꼬리를_담은_예외다() {
		// given
		runner.softwareExits.add(1);

		// when / then
		assertThatThrownBy(() -> transcoder(false).transcode(source, workDir))
				.isInstanceOf(IllegalStateException.class)
				.isNotInstanceOf(UnprocessableMediaException.class)
				.hasMessageContaining("x264 stderr tail");
	}

	@Test
	void 소리_스트림이_없으면_소리_인코딩_옵션을_넣지_않는다() throws Exception {
		// given
		runner.sourceProbe = probeJson("10.0", "h264", 1280, 720, false, "30/1");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		List<String> command = runner.encodes().get(0);
		assertThat(command).doesNotContain("-c:a", "aac", "-b:a");
	}

	@ParameterizedTest
	@CsvSource({"60/1, 60", "30000/1001, 60", "24/1, 48", "0/0, 60", "2/5, 2"})
	void GOP는_30fps를_넘지_않는_원본_fps의_2배다(String frameRate, String gop) throws Exception {
		// given
		runner.sourceProbe = probeJson("10.0", "h264", 1280, 720, true, frameRate);

		// when
		transcoder(false).transcode(source, workDir);

		// then
		List<String> command = runner.encodes().get(0);
		assertThat(command.get(command.indexOf("-g") + 1)).isEqualTo(gop);
	}

	@Test
	void 인코딩_타임아웃은_60초에_길이의_2배를_더한다() {
		// when / then
		VideoTranscoder transcoder = transcoder(false);
		assertThat(transcoder.encodeTimeout(180)).isEqualTo(Duration.ofSeconds(420));
		assertThat(transcoder.encodeTimeout(10)).isEqualTo(Duration.ofSeconds(80));
	}

	@Test
	void 인코딩에는_길이에_맞춘_타임아웃을_쓰고_검사와_포스터에는_기본_타임아웃을_쓴다() throws Exception {
		// when
		transcoder(false).transcode(source, workDir);

		// then
		for (int i = 0; i < runner.commands.size(); i++) {
			Duration expected = runner.commands.get(i).contains("libx264") ? Duration.ofSeconds(80) : PROBE_TIMEOUT;
			assertThat(runner.timeouts.get(i)).isEqualTo(expected);
		}
	}

	@Test
	void 길이가_짧으면_포스터는_길이의_절반_시점이다() throws Exception {
		// given
		runner.sourceProbe = probeJson("1.2");
		runner.outputProbe = probeJson("1.2");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		assertThat(runner.posterDisplay()).containsSequence("-ss", "0.6", "-f", "mov", "-i",
				workDir.resolve("v.mp4").toString());
	}

	@Test
	void 길이가_2초_이상이면_포스터는_1초_시점이다() throws Exception {
		// given
		runner.sourceProbe = probeJson("42.0");
		runner.outputProbe = probeJson("42.0");

		// when
		transcoder(false).transcode(source, workDir);

		// then
		assertThat(runner.posterDisplay()).containsSequence("-ss", "1", "-f", "mov");
	}

	@Test
	void 결과의_크기와_길이는_변환본을_ffprobe로_읽은_값이다() throws Exception {
		// given
		runner.sourceProbe = probeJson("10.0", "h264", 1920, 1080, true, "30/1");
		runner.outputProbe = probeJson("9.9876", "h264", 720, 1280, true, "30/1");

		// when
		TranscodedVideo video = transcoder(false).transcode(source, workDir);

		// then
		assertThat(video.width()).isEqualTo(720);
		assertThat(video.height()).isEqualTo(1280);
		assertThat(video.durationMs()).isEqualTo(9988);
		assertThat(video.video()).isEqualTo(workDir.resolve("v.mp4"));
		assertThat(video.poster()).isEqualTo(workDir.resolve("d.webp"));
		assertThat(video.thumb()).isEqualTo(workDir.resolve("t.webp"));
		List<String> outputProbe = runner.commands.stream()
				.filter(c -> c.get(0).equals("ffprobe") && c.get(c.size() - 1).endsWith("v.mp4")).findFirst().orElseThrow();
		assertThat(outputProbe).containsSequence("-protocol_whitelist", "file", "-f", "mov");
	}

	@Test
	void VAAPI_실행이_시간_초과로_끝나면_같은_호출에서_소프트웨어로_다시_인코딩한다() throws Exception {
		// given
		runner.vaapiThrows.add(new IllegalStateException("ffmpeg 시간 초과(70초)"));

		// when
		TranscodedVideo video = transcoder(true).transcode(source, workDir);

		// then
		List<List<String>> encodes = runner.encodes();
		assertThat(encodes).hasSize(2);
		assertThat(encodes.get(0)).contains("h264_vaapi");
		assertThat(encodes.get(1)).contains("libx264");
		assertThat(video.video()).isEqualTo(workDir.resolve("v.mp4"));
	}

	@Test
	void VAAPI_실행_예외도_연속_실패로_세어_세_번이면_네_번째부터_VAAPI를_쓰지_않는다() throws Exception {
		// given
		VideoTranscoder transcoder = transcoder(true);
		for (int i = 0; i < 3; i++) {
			runner.vaapiThrows.add(new IllegalStateException("ffmpeg 시간 초과(70초)"));
		}

		// when
		for (int i = 0; i < 3; i++) {
			transcoder.transcode(source, workDir);
		}
		runner.commands.clear();
		transcoder.transcode(source, workDir);

		// then
		assertThat(transcoder.vaapiEnabled()).isFalse();
		assertThat(runner.encodes()).hasSize(1);
		assertThat(runner.encodes().get(0)).contains("libx264").doesNotContain("h264_vaapi");
	}

	@Test
	void VAAPI_실행_중_인터럽트되면_소프트웨어로_넘어가지_않고_예외를_올린다() {
		// given
		VideoTranscoder transcoder = transcoder(true);
		runner.vaapiThrows.add(new IllegalStateException("ffmpeg 실행 중 중단됨", new InterruptedException()));

		// when / then
		assertThatThrownBy(() -> transcoder.transcode(source, workDir))
				.isInstanceOf(IllegalStateException.class)
				.hasMessageContaining("중단됨");
		assertThat(runner.encodes()).hasSize(1);
		assertThat(runner.commands).noneMatch(c -> c.contains("libx264"));
		assertThat(Thread.currentThread().isInterrupted()).isTrue();
		assertThat(transcoder.vaapiEnabled()).isTrue();
	}

	@Test
	void VAAPI_타임아웃은_60초에_길이의_1배를_더한다() {
		// when / then
		VideoTranscoder transcoder = transcoder(true);
		assertThat(transcoder.vaapiEncodeTimeout(180)).isEqualTo(Duration.ofSeconds(240));
		assertThat(transcoder.vaapiEncodeTimeout(10)).isEqualTo(Duration.ofSeconds(70));
	}

	@Test
	void VAAPI_인코딩에는_짧은_타임아웃을_대체_소프트웨어에는_긴_타임아웃을_쓴다() throws Exception {
		// given: 길이 10초
		runner.vaapiExits.add(1);

		// when
		transcoder(true).transcode(source, workDir);

		// then
		for (int i = 0; i < runner.commands.size(); i++) {
			List<String> command = runner.commands.get(i);
			if (command.contains("h264_vaapi")) {
				assertThat(runner.timeouts.get(i)).isEqualTo(Duration.ofSeconds(70));
			} else if (command.contains("libx264")) {
				assertThat(runner.timeouts.get(i)).isEqualTo(Duration.ofSeconds(80));
			}
		}
		assertThat(runner.encodes()).hasSize(2);
	}

	@Test
	void 소프트웨어_명령은_디코더와_인코더_스레드를_모두_2개로_제한한다() throws Exception {
		// when
		transcoder(false).transcode(source, workDir);

		// then: -i 앞은 디코더, 뒤는 libx264 인코더
		List<String> command = runner.encodes().get(0);
		int input = command.indexOf("-i");
		assertThat(command.subList(0, input)).containsSequence("-threads", "2");
		assertThat(command.subList(input, command.size())).containsSequence("-threads", "2");
		assertThat(command.stream().filter("-threads"::equals)).hasSize(2);
	}
}
