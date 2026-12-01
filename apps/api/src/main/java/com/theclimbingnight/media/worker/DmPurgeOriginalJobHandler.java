package com.theclimbingnight.media.worker;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaTargetType;
import java.io.IOException;
import org.springframework.transaction.support.TransactionTemplate;

/** 내린 DM 사진의 NAS 원본을 지우고 original_path를 비운다. 파일이 이미 없어도 성공한다. */
public class DmPurgeOriginalJobHandler implements JobHandler {

	private final OriginalStore originals;
	private final DmMediaRepository medias;
	private final TransactionTemplate tx;

	public DmPurgeOriginalJobHandler(OriginalStore originals, DmMediaRepository medias, TransactionTemplate tx) {
		this.originals = originals;
		this.medias = medias;
		this.tx = tx;
	}

	@Override
	public MediaJobKind kind() {
		return MediaJobKind.PURGE_ORIGINAL;
	}

	@Override
	public MediaTargetType targetType() {
		return MediaTargetType.DM_MEDIA;
	}

	@Override
	public void handle(MediaJob job) throws IOException {
		long id = job.getTargetId();
		String path = tx.execute(s -> medias.findByIdForUpdate(id).map(DmMedia::getOriginalPath).orElse(null));
		if (path == null) {
			return;
		}
		originals.delete(path);
		// 잠금 읽기로 최신 행을 받아 비운다. 잠금 없이 읽으면 그 사이 커밋된 값(failure_notified 등)을 전체 열 UPDATE가 덮는다.
		tx.executeWithoutResult(s -> medias.findByIdForUpdate(id).ifPresent(DmMedia::clearOriginal));
	}
}
