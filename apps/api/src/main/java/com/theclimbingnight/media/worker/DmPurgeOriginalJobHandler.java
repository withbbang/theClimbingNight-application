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
		DmMedia media = tx.execute(s -> medias.findById(job.getTargetId()).orElse(null));
		if (media == null || media.getOriginalPath() == null) {
			return;
		}
		originals.delete(media.getOriginalPath());
		tx.executeWithoutResult(s -> medias.findById(media.getId()).ifPresent(DmMedia::clearOriginal));
	}
}
