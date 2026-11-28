package com.theclimbingnight.media.worker;

import com.theclimbingnight.common.FailureSummary;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostMediaStatus;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.storage.MediaStorage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Clock;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 업로드를 받아 NAS에 원본을 두고 공개본을 공개 버킷에 올린다. 사진은 WebP 두 장(d·t), 영상은 변환본 mp4와 포스터·썸네일
 * WebP 세 파일({@link PostMedia#publicKeys()} 순서)이다.
 * 게시물 상태는 공개본을 올리기 전과 후에 다시 본다. 올린 뒤의 확인은 게시물 행을 잠근 트랜잭션에서 READY 기록과 함께
 * 해서, 숨김·삭제(같은 행을 잠근다)와 엇갈려도 "숨겼는데 공개본이 남는" 일이 없다. 숨겨졌으면 방금 올린 파일을 모두 지운다.
 * 임시 파일은 작업 폴더({@link WorkerProperties#workDir()}, 운영은 /media/work/theclimbingnight-media) 아래 {@code media-*} 폴더에 두고 끝나면
 * 지운다. 프로세스가 죽어 남은 폴더는 워커가 뜰 때 {@link WorkDirCleaner}가 지운다. 종료 신호(인터럽트)로 업로드가 끊기면
 * 방금 올린 공개본은 인터럽트 표시를 잠시 내린 채 지운다(켜진 채면 SDK가 삭제도 실패시킬 수 있다).
 */
public class ProcessJobHandler implements JobHandler {

	private static final Logger log = LoggerFactory.getLogger(ProcessJobHandler.class);
	static final String WEBP = "image/webp";
	static final String MP4 = "video/mp4";

	private final MediaStorage storage;
	private final OriginalStore originals;
	private final ImageTranscoder transcoder;
	private final VideoTranscoder videoTranscoder;
	private final PostRepository posts;
	private final PostMediaRepository mediaRepository;
	private final TransactionTemplate tx;
	private final Clock clock;
	private final Path workRoot;

	public ProcessJobHandler(MediaStorage storage, OriginalStore originals, ImageTranscoder transcoder,
			VideoTranscoder videoTranscoder, PostRepository posts, PostMediaRepository mediaRepository,
			TransactionTemplate tx, Clock clock, Path workRoot) {
		this.storage = storage;
		this.originals = originals;
		this.transcoder = transcoder;
		this.videoTranscoder = videoTranscoder;
		this.posts = posts;
		this.mediaRepository = mediaRepository;
		this.tx = tx;
		this.clock = clock;
		this.workRoot = workRoot;
	}

	@Override
	public MediaJobKind kind() {
		return MediaJobKind.PROCESS;
	}

	@Override
	public void handle(MediaJob job) throws IOException {
		PostMedia media = tx.execute(s -> mediaRepository.findById(job.getTargetId()).orElse(null));
		if (media == null) {
			return;
		}
		if (media.getStatus() == PostMediaStatus.READY) {
			// 지난 시도가 READY까지 기록하고 업로드 삭제에서 실패했다.
			storage.deleteUpload(media.getUploadKey());
			return;
		}
		if (!postPending(media.getPostId())) {
			return;
		}
		processFromUpload(media, media.getPublicKey());
	}

	/** 업로드에서 원본을 저장하고 변환해 publicKey에 올린다. 올렸으면 업로드를 지우고 true. */
	boolean processFromUpload(PostMedia media, String publicKey) throws IOException {
		Path workDir = Files.createTempDirectory(workRoot, WorkDirCleaner.PREFIX + media.getId() + "-");
		try {
			Path source = Files.createTempFile(workDir, "source-", "." + extension(media));
			try (InputStream in = storage.openUpload(media.getUploadKey())) {
				Files.copy(in, source, StandardCopyOption.REPLACE_EXISTING);
			}
			String originalPath;
			try (InputStream in = Files.newInputStream(source)) {
				// 앞선 시도가 이미 원본 경로를 기록했으면 같은 경로에 덮어쓴다. 달이 바뀐 재시도에서 새 경로를 만들면
				// 먼저 쓴 원본이 어느 행에도 묶이지 않아 지워지지 않는다.
				originalPath = media.getOriginalPath() != null
						? originals.saveAt(media.getOriginalPath(), media.getId(), in)
						: originals.save(media.getId(), extension(media), in, clock.instant());
			}
			tx.executeWithoutResult(s -> mediaRepository.findById(media.getId())
					.ifPresent(m -> m.recordOriginal(originalPath)));
			boolean published = publish(media, source, originalPath, publicKey, workDir);
			if (published) {
				storage.deleteUpload(media.getUploadKey());
			}
			return published;
		} finally {
			deleteRecursively(workDir);
		}
	}

	/** NAS 원본에서 변환해 publicKey에 올린다. 올렸으면 true. */
	boolean processFromOriginal(PostMedia media, String publicKey) throws IOException {
		Path workDir = Files.createTempDirectory(workRoot, WorkDirCleaner.PREFIX + media.getId() + "-");
		try {
			Path source = Files.createTempFile(workDir, "source-", "." + extension(media));
			try (InputStream in = originals.open(media.getOriginalPath())) {
				Files.copy(in, source, StandardCopyOption.REPLACE_EXISTING);
			}
			return publish(media, source, media.getOriginalPath(), publicKey, workDir);
		} finally {
			deleteRecursively(workDir);
		}
	}

	private boolean publish(PostMedia media, Path source, String originalPath, String publicKey, Path workDir)
			throws IOException {
		long mediaId = media.getId();
		Output output = transcode(media, source, workDir);
		Boolean stillPending = tx.execute(s -> mediaRepository.findById(mediaId)
				.map(m -> isPending(posts.findById(m.getPostId()).orElse(null))).orElse(false));
		if (!Boolean.TRUE.equals(stillPending)) {
			return false;
		}
		List<String> keys = media.publicKeysAt(publicKey);
		Boolean committed;
		try {
			for (int i = 0; i < keys.size(); i++) {
				PublicFile file = output.files().get(i);
				storage.putPublic(keys.get(i), file.path(), file.contentType());
			}
			committed = tx.execute(s -> markReadyIfPending(mediaId, originalPath, publicKey, output));
		} catch (RuntimeException e) {
			// READY를 기록하지 못했다. 복원(RELEASE)은 시도마다 새 키를 쓰므로 여기서 지우지 않으면 아무도 지우지 않는다.
			Interrupts.runUninterrupted(() -> deletePublicQuietly(storage, keys, e));
			throw e;
		}
		if (!Boolean.TRUE.equals(committed)) {
			for (String key : keys) {
				storage.deletePublic(key);
			}
			return false;
		}
		return true;
	}

	/** 공개본 파일은 {@link PostMedia#publicKeysAt} 순서다. byteSize는 사진이면 표시본, 영상이면 변환본 mp4 크기. */
	private Output transcode(PostMedia media, Path source, Path workDir) throws IOException {
		if (media.isVideo()) {
			TranscodedVideo video = videoTranscoder.transcode(source, workDir);
			return new Output(List.of(new PublicFile(video.video(), MP4), new PublicFile(video.poster(), WEBP),
					new PublicFile(video.thumb(), WEBP)), video.width(), video.height(), Files.size(video.video()),
					video.durationMs());
		}
		TranscodedImage image = transcoder.transcode(source, workDir);
		return new Output(List.of(new PublicFile(image.display(), WEBP), new PublicFile(image.thumb(), WEBP)),
				image.width(), image.height(), Files.size(image.display()), null);
	}

	/** 업로드·NAS 원본 확장자. 영상은 업로드 키처럼 mp4, 사진은 jpg. */
	private static String extension(PostMedia media) {
		return media.isVideo() ? "mp4" : "jpg";
	}

	/** 실패 처리 중의 정리. 정리 실패는 원래 예외에 덧붙이고 원래 예외를 그대로 던지게 한다. */
	static void deletePublicQuietly(MediaStorage storage, List<String> keys, Exception cause) {
		for (String key : keys) {
			try {
				storage.deletePublic(key);
			} catch (RuntimeException cleanup) {
				cause.addSuppressed(cleanup);
			}
		}
	}

	/** 게시물 행을 잠근 채 아직 PENDING인지 보고, 맞으면 미디어를 READY로, 모두 READY면 게시물을 보이게 한다. */
	private boolean markReadyIfPending(long mediaId, String originalPath, String publicKey, Output output) {
		PostMedia media = mediaRepository.findById(mediaId).orElse(null);
		if (media == null) {
			return false;
		}
		Post post = posts.findByIdForUpdate(media.getPostId()).orElse(null);
		if (!isPending(post)) {
			return false;
		}
		media.markReady(originalPath, output.width(), output.height(), output.byteSize(), output.durationMs());
		media.movePublicKey(publicKey);
		markVisibleIfAllReady(post, mediaRepository, clock);
		return true;
	}

	static void markVisibleIfAllReady(Post post, PostMediaRepository mediaRepository, Clock clock) {
		boolean allReady = mediaRepository.findAllByPostIdOrderBySortOrder(post.getId()).stream()
				.allMatch(m -> m.getStatus() == PostMediaStatus.READY);
		if (allReady) {
			post.markVisible(clock.instant());
		}
	}

	static boolean isPending(Post post) {
		return post != null && post.getDeletedAt() == null && post.getStatus() == PostStatus.PENDING;
	}

	private boolean postPending(long postId) {
		return Boolean.TRUE.equals(tx.execute(s -> isPending(posts.findById(postId).orElse(null))));
	}

	/** 임시 폴더 정리 실패는 로그만 남긴다. 원래 예외를 덮거나 성공한 작업을 실패로 바꾸지 않는다. */
	static void deleteRecursively(Path dir) {
		if (!Files.exists(dir)) {
			return;
		}
		try (Stream<Path> paths = Files.walk(dir)) {
			for (Path p : paths.sorted(Comparator.reverseOrder()).toList()) {
				Files.deleteIfExists(p);
			}
		} catch (IOException | RuntimeException e) {
			log.warn("임시 폴더 삭제 실패 {} {}", dir, FailureSummary.of(e));
		}
	}

	private record PublicFile(Path path, String contentType) {
	}

	private record Output(List<PublicFile> files, int width, int height, long byteSize, Integer durationMs) {
	}
}
