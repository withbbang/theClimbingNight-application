package com.theclimbingnight.media.worker;

import com.theclimbingnight.media.worker.ProcessRunner.ProcessResult;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 워커가 뜰 때 VAAPI 하드웨어 인코딩을 쓸 수 있는지 본다. 장치 파일이 없으면 실행하지 않고 false, 있으면 1초짜리 합성 영상을
 * {@code h264_vaapi}로 인코딩해 보고 종료 코드 0이면 true다. 드라이버가 없거나 장치 권한이 없을 때도 첫 작업 전에 걸러진다.
 * 입력은 ffmpeg 내부 합성 소스(lavfi)라 사용자 파일을 읽지 않으므로 {@code -protocol_whitelist}는 두지 않는다.
 */
public final class VaapiProbe {

	private static final Logger log = LoggerFactory.getLogger(VaapiProbe.class);
	static final Duration TIMEOUT = Duration.ofSeconds(30);

	private VaapiProbe() {
	}

	public static boolean available(ProcessRunner runner, Path device) {
		if (!Files.exists(device)) {
			return false;
		}
		try {
			ProcessResult result = runner.run(command(device), TIMEOUT);
			if (result.exitCode() != 0) {
				log.warn("VAAPI 시험 인코딩 실패(종료 코드 {}): {}", result.exitCode(), result.stderrTail());
				return false;
			}
			return true;
		} catch (IOException | RuntimeException e) {
			log.warn("VAAPI 시험 인코딩 실행 실패: {}", e.getMessage());
			return false;
		}
	}

	static List<String> command(Path device) {
		return List.of("ffmpeg", "-nostdin", "-v", "error", "-vaapi_device", device.toString(),
				"-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "1",
				"-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi", "-f", "null", "-");
	}
}
