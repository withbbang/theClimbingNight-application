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
}
