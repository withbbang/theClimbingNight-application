package com.theclimbingnight.media.worker;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.media.storage.MediaStorage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Clock;
import java.util.List;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * DM 사진 업로드를 받아 NAS에 원본을 두고 WebP 두 장(큰 것·작은 것)을 비공개 버킷에 올린 뒤 READY로 둔다. 메시지는
 * 만들지 않는다(게시기가 READY 사진으로 만든다). 잠그는 것은 {@code dm_media} 행 하나뿐이다.
 * <p>
 * 확정하는 트랜잭션에서 사진이 이미 PROCESSING이 아니면(지우기·탈퇴가 REMOVED로 바꾸고 정리 작업을 만들었다) 그 정리
 * 작업이 이미 돌았을 수 있으므로 방금 올린 두 장을 직접 지운다.
 */
public class DmProcessJobHandler implements JobHandler {

	private final MediaStorage storage;
	private final OriginalStore originals;
	private final ImageTranscoder transcoder;
	private final DmMediaRepository medias;
	private final TransactionTemplate tx;
	private final Clock clock;
	private final Path workRoot;

	public DmProcessJobHandler(MediaStorage storage, OriginalStore originals, ImageTranscoder transcoder,
			DmMediaRepository medias, TransactionTemplate tx, Clock clock, Path workRoot) {
		this.storage = storage;
		this.originals = originals;
		this.transcoder = transcoder;
		this.medias = medias;
		this.tx = tx;
		this.clock = clock;
		this.workRoot = workRoot;
	}

	@Override
	public MediaJobKind kind() {
		return MediaJobKind.PROCESS;
	}

	@Override
	public MediaTargetType targetType() {
		return MediaTargetType.DM_MEDIA;
	}

	@Override
	public void handle(MediaJob job) throws IOException {
		DmMedia media = tx.execute(s -> medias.findById(job.getTargetId()).orElse(null));
		if (media == null) {
			return;
		}
		if (media.getStatus() == DmMediaStatus.READY) {
			// 지난 시도가 READY까지 기록하고 업로드 삭제에서 실패했다.
			storage.deleteUpload(media.getUploadKey());
			return;
		}
		if (media.getStatus() != DmMediaStatus.PROCESSING) {
			return;
		}
		Path workDir = Files.createTempDirectory(workRoot, WorkDirCleaner.PREFIX + "dm-" + media.getId() + "-");
		try {
			process(media, workDir);
		} finally {
			ProcessJobHandler.deleteRecursively(workDir);
		}
	}

	private void process(DmMedia media, Path workDir) throws IOException {
		long mediaId = media.getId();
		Path source = Files.createTempFile(workDir, "source-", ".jpg");
		try (InputStream in = storage.openUpload(media.getUploadKey())) {
			Files.copy(in, source, StandardCopyOption.REPLACE_EXISTING);
		}
		String originalPath;
		try (InputStream in = Files.newInputStream(source)) {
			// 지난 시도가 이미 경로를 기록했으면 같은 경로에 다시 쓴다(달이 바뀐 재시도가 원본을 둘로 만들지 않게).
			originalPath = media.getOriginalPath() != null
					? originals.saveAt(media.getOriginalPath(), mediaId, in)
					: originals.saveDm(mediaId, in, clock.instant());
		}
		// 그새 내려졌어도 경로를 남겨 PURGE_ORIGINAL이 지우게 한다. 잠가서 읽어야 내린 상태를 덮어쓰지 않는다.
		tx.executeWithoutResult(s -> medias.findByIdForUpdate(mediaId).ifPresent(m -> m.recordOriginal(originalPath)));
		TranscodedImage image = transcoder.transcode(source, workDir);
		List<String> keys = List.of(media.getLargeKey(), media.getSmallKey());
		Boolean ready;
		try {
			storage.putPrivate(media.getLargeKey(), image.display(), ProcessJobHandler.WEBP);
			storage.putPrivate(media.getSmallKey(), image.thumb(), ProcessJobHandler.WEBP);
			ready = tx.execute(s -> markReadyIfProcessing(mediaId, image));
		} catch (RuntimeException e) {
			// READY로 기록하지 못했다. 재시도는 같은 키에 다시 올린다.
			deletePrivateQuietly(keys, e);
			throw e;
		}
		if (Boolean.TRUE.equals(ready)) {
			storage.deleteUpload(media.getUploadKey());
		} else {
			keys.forEach(storage::deletePrivate);
		}
	}

	private boolean markReadyIfProcessing(long mediaId, TranscodedImage image) {
		DmMedia media = medias.findByIdForUpdate(mediaId).orElse(null);
		if (media == null || media.getStatus() != DmMediaStatus.PROCESSING) {
			return false;
		}
		media.markReady(image.width(), image.height());
		return true;
	}

	private void deletePrivateQuietly(List<String> keys, Exception cause) {
		for (String key : keys) {
			try {
				storage.deletePrivate(key);
			} catch (RuntimeException cleanup) {
				cause.addSuppressed(cleanup);
			}
		}
	}
}
