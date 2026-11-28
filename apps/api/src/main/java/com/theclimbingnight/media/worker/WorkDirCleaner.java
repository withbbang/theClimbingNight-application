package com.theclimbingnight.media.worker;

import com.theclimbingnight.common.FailureSummary;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 워커가 뜰 때 작업 폴더(운영 /media/work/theclimbingnight-media)를 만들고(없으면) 바로 아래의 {@code media-*} 폴더·파일을 지운다. 처리 중 죽은 프로세스가
 * 남긴 찌꺼기다. 루프가 돌기 전에만 부르므로 지금 쓰는 폴더를 지우지 않는다. 다른 이름은 건드리지 않는다.
 */
final class WorkDirCleaner {

	private static final Logger log = LoggerFactory.getLogger(WorkDirCleaner.class);
	static final String PREFIX = "media-";

	private WorkDirCleaner() {
	}

	/** 작업 폴더가 없으면 만들고 찌꺼기를 지운다. 만들지 못하면 처리를 못 하니 기동을 멈춘다. */
	static void prepare(Path workDir) {
		try {
			Files.createDirectories(workDir);
		} catch (IOException e) {
			throw new UncheckedIOException("작업 폴더를 만들 수 없습니다: " + workDir, e);
		}
		clean(workDir);
	}

	static void clean(Path workDir) {
		if (!Files.isDirectory(workDir)) {
			return;
		}
		List<Path> leftovers;
		try (Stream<Path> children = Files.list(workDir)) {
			leftovers = children.filter(p -> p.getFileName().toString().startsWith(PREFIX)).toList();
		} catch (IOException | RuntimeException e) {
			log.warn("작업 폴더 정리 실패 {} {}", workDir, FailureSummary.of(e));
			return;
		}
		leftovers.forEach(ProcessJobHandler::deleteRecursively);
		if (!leftovers.isEmpty()) {
			log.info("작업 폴더에 남은 {}개를 지웠습니다 {}", leftovers.size(), workDir);
		}
	}
}
