package com.theclimbingnight.media.worker;

import com.theclimbingnight.media.worker.ProcessRunner.ProcessResult;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * JPEG 원본을 WebP 두 장(긴 변 1080px 표시용, 480px 썸네일)으로 바꾼다. 프로필 사진은 가운데를 정사각으로 잘라
 * 320px·96px 두 장으로 바꾼다({@link #transcodeSquare}). 원본보다 키우지 않고, 위치 정보 같은 메타데이터는
 * 모두 지운다. 크기는 회전이 반영된 결과물을 ffprobe로 읽는다.
 * <p>
 * {@code -map_metadata -1}은 컨테이너·스트림 메타데이터만 지운다. 최근 ffmpeg는 JPEG EXIF(GPS 포함)를 프레임 사이드
 * 데이터·프레임 태그로 들고 다녀서 인코더가 다시 써 넣을 수 있으므로, 필터에서 {@link #STRIP_FRAME_METADATA}로 함께 지운다.
 * <p>
 * 입력은 사용자가 올린 파일이라 형식을 JPEG로 고정하고({@code -f jpeg_pipe}) 파일 프로토콜만 허용한다. 재생목록처럼
 * 다른 파일이나 네트워크를 읽게 만드는 입력을 막는다. 영상 포스터({@link #posterFrames})는 같은 규칙에 입력 형식만 {@code -f mov}다.
 */
public class ImageTranscoder {

	static final int DISPLAY_LONG_SIDE = 1080;
	static final int THUMB_LONG_SIDE = 480;
	static final int LARGE_SIDE = 320;
	static final int SMALL_SIDE = 96;
	static final String SQUARE_CROP = "crop='min(iw,ih)':'min(iw,ih)'";
	static final String STRIP_FRAME_METADATA = "sidedata=mode=delete,metadata=mode=delete";
	private static final Pattern SIZE = Pattern.compile("(\\d+)x(\\d+)");

	private final ProcessRunner runner;
	private final Duration timeout;

	public ImageTranscoder(ProcessRunner runner, Duration timeout) {
		this.runner = runner;
		this.timeout = timeout;
	}

	public TranscodedImage transcode(Path source, Path workDir) throws IOException {
		return displayAndThumb(jpegInput(source), workDir);
	}

	/**
	 * 영상의 atSeconds 시점 프레임 하나로 포스터(d.webp, 긴 변 1080px)와 썸네일(t.webp, 480px)을 만든다. 사진과 같은 규칙이고
	 * 입력 형식만 {@code -f mov}다. 회전은 ffmpeg 기본 autorotate가 반영한다.
	 */
	public TranscodedImage posterFrames(Path video, double atSeconds, Path workDir) throws IOException {
		return displayAndThumb(List.of("-ss", seconds(atSeconds), "-f", "mov", "-i", video.toString()), workDir);
	}

	/** 밀리초까지 반올림하고 뒤의 0은 뺀다(1.0 → "1", 0.6 → "0.6"). */
	static String seconds(double value) {
		return BigDecimal.valueOf(Math.round(value * 1000), 3).stripTrailingZeros().toPlainString();
	}

	private TranscodedImage displayAndThumb(List<String> input, Path workDir) throws IOException {
		Path display = workDir.resolve("d.webp");
		Path thumb = workDir.resolve("t.webp");
		run(webp(input, display, scale(DISPLAY_LONG_SIDE)));
		run(webp(input, thumb, scale(THUMB_LONG_SIDE)));
		Path probe = workDir.resolve("probe.txt");
		run(List.of("ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "webp_pipe",
				"-select_streams", "v:0", "-show_entries", "stream=width,height",
				"-of", "csv=s=x:p=0", "-o", probe.toString(), display.toString()));
		Matcher size = SIZE.matcher(Files.readString(probe).strip());
		if (!size.matches()) {
			throw new IllegalStateException("ffprobe 크기 형식 오류");
		}
		return new TranscodedImage(display, thumb, Integer.parseInt(size.group(1)), Integer.parseInt(size.group(2)));
	}

	/** 프로필 사진의 정사각 두 장. */
	public record SquareImage(Path large, Path small) {
	}

	/** 가운데를 정사각으로 자른 뒤 한 변을 320px·96px 이하로 줄인다. 원본이 더 작으면 키우지 않는다. */
	public SquareImage transcodeSquare(Path source, Path workDir) throws IOException {
		Path large = workDir.resolve("l.webp");
		Path small = workDir.resolve("s.webp");
		run(webp(jpegInput(source), large, SQUARE_CROP + ",scale='min(" + LARGE_SIDE + ",iw)':-1"));
		run(webp(jpegInput(source), small, SQUARE_CROP + ",scale='min(" + SMALL_SIDE + ",iw)':-1"));
		return new SquareImage(large, small);
	}

	/** 가로가 길면 너비를, 세로가 길면 높이를 longSide 이하로 맞추고 다른 변은 비율대로(-1) 둔다. */
	static String scale(int longSide) {
		return "scale='if(gte(iw,ih),min(" + longSide + ",iw),-1)':'if(gte(iw,ih),-1,min(" + longSide + ",ih))'";
	}

	private static List<String> jpegInput(Path source) {
		return List.of("-f", "jpeg_pipe", "-i", source.toString());
	}

	/** input은 입력 형식을 고정한 {@code -f <형식> -i <파일>}(앞에 입력 옵션이 더 붙을 수 있다). */
	private static List<String> webp(List<String> input, Path out, String filter) {
		List<String> command = new ArrayList<>(List.of("ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "2",
				"-protocol_whitelist", "file"));
		command.addAll(input);
		command.addAll(List.of("-map_metadata", "-1", "-vf", filter + "," + STRIP_FRAME_METADATA,
				"-c:v", "libwebp", "-quality", "80", "-frames:v", "1", out.toString()));
		return List.copyOf(command);
	}

	private void run(List<String> command) throws IOException {
		ProcessResult result = runner.run(command, timeout);
		if (result.exitCode() != 0) {
			throw new IllegalStateException(command.get(0) + " 종료 코드 " + result.exitCode() + ": " + result.stderrTail());
		}
	}
}
