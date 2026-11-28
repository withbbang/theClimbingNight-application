package com.theclimbingnight.media.worker;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class WorkDirCleanerTest {

	@TempDir
	Path workDir;

	@Test
	void 워커가_뜰_때_작업_폴더의_media_찌꺼기만_지운다() throws Exception {
		// given: 죽은 프로세스가 남긴 폴더(안에 파일 포함)와 파일, 그리고 다른 이름
		Path leftoverDir = Files.createDirectory(workDir.resolve("media-1-x"));
		Files.writeString(Files.createDirectory(leftoverDir.resolve("sub")).resolve("v.mp4"), "video");
		Path leftoverFile = Files.writeString(workDir.resolve("media-proc-y.log"), "log");
		Path other = Files.writeString(workDir.resolve("other.txt"), "keep");
		Path otherDir = Files.createDirectory(workDir.resolve("profile-1-z"));

		// when
		WorkDirCleaner.clean(workDir);

		// then
		assertThat(leftoverDir).doesNotExist();
		assertThat(leftoverFile).doesNotExist();
		assertThat(other).exists();
		assertThat(otherDir).exists();
	}

	@Test
	void 작업_폴더가_없으면_아무것도_하지_않는다() {
		WorkDirCleaner.clean(workDir.resolve("missing"));
		assertThat(workDir.resolve("missing")).doesNotExist();
	}

	@Test
	void 준비하면_없는_작업_폴더를_만든다() throws Exception {
		// given
		Path missing = workDir.resolve("tmp").resolve(WorkerProperties.DEFAULT_WORK_DIR_NAME);

		// when
		WorkDirCleaner.prepare(missing);

		// then
		assertThat(missing).isDirectory();
	}

	@Test
	void 준비하면_있는_작업_폴더의_media_찌꺼기를_지운다() throws Exception {
		// given
		Path leftover = Files.createDirectory(workDir.resolve("media-2-x"));

		// when
		WorkDirCleaner.prepare(workDir);

		// then
		assertThat(leftover).doesNotExist();
	}

	@Test
	void 작업_폴더_기본값은_임시_폴더_아래_전용_폴더다() {
		// when
		WorkerProperties properties = new WorkerProperties(true, null, null, null, null, null, null, null);

		// then: 공용 임시 폴더의 다른 프로그램 media-* 를 지우지 않게
		assertThat(properties.workDir())
				.isEqualTo(Path.of(System.getProperty("java.io.tmpdir"), "theclimbingnight-media"));
	}
}
