package com.theclimbingnight.media.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.theclimbingnight.media.worker.ProcessRunner.ProcessResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class VaapiProbeTest {

	@Mock ProcessRunner runner;
	@TempDir Path dir;

	@Test
	void 장치_파일이_없으면_실행하지_않고_쓸_수_없다고_본다() {
		// when
		boolean available = VaapiProbe.available(runner, dir.resolve("renderD128"));

		// then
		assertThat(available).isFalse();
		verifyNoInteractions(runner);
	}

	@Test
	void 합성_영상_인코딩이_실패하면_쓸_수_없다고_본다() throws Exception {
		// given
		Path device = Files.createFile(dir.resolve("renderD128"));
		given(runner.run(anyList(), any())).willReturn(new ProcessResult(1, "No VA display found"));

		// when / then
		assertThat(VaapiProbe.available(runner, device)).isFalse();
	}

	@Test
	void 실행이_예외로_끝나면_쓸_수_없다고_본다() throws Exception {
		// given
		Path device = Files.createFile(dir.resolve("renderD128"));
		given(runner.run(anyList(), any())).willThrow(new IllegalStateException("ffmpeg 시간 초과"));

		// when / then
		assertThat(VaapiProbe.available(runner, device)).isFalse();
	}

	@Test
	void 합성_영상을_h264_vaapi로_인코딩해_되면_쓸_수_있다고_본다() throws Exception {
		// given
		Path device = Files.createFile(dir.resolve("renderD128"));
		given(runner.run(anyList(), any())).willReturn(new ProcessResult(0, ""));

		// when
		boolean available = VaapiProbe.available(runner, device);

		// then
		assertThat(available).isTrue();
		@SuppressWarnings("unchecked")
		ArgumentCaptor<List<String>> captor = ArgumentCaptor.forClass(List.class);
		verify(runner).run(captor.capture(), any());
		assertThat(captor.getValue()).startsWith("ffmpeg", "-nostdin")
				.containsSequence("-vaapi_device", device.toString())
				.containsSequence("-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "1")
				.containsSequence("-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi")
				.endsWith("-f", "null", "-");
	}
}
