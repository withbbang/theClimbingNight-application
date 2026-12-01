package com.theclimbingnight.media.worker;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.media.storage.MediaStorage;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 내린 DM 사진의 비공개 결과물·업로드 객체를 지운다. R2(S3) 삭제는 객체가 없어도 성공한다. 비공개 버킷이라 CDN 캐시를
 * 비우지 않는다. NAS 원본은 PURGE_ORIGINAL이 지운다.
 */
public class DmDeleteMediaJobHandler implements JobHandler {

	private final MediaStorage storage;
	private final DmMediaRepository medias;
	private final TransactionTemplate tx;

	public DmDeleteMediaJobHandler(MediaStorage storage, DmMediaRepository medias, TransactionTemplate tx) {
		this.storage = storage;
		this.medias = medias;
		this.tx = tx;
	}

	@Override
	public MediaJobKind kind() {
		return MediaJobKind.DELETE_MEDIA;
	}

	@Override
	public MediaTargetType targetType() {
		return MediaTargetType.DM_MEDIA;
	}

	@Override
	public void handle(MediaJob job) {
		DmMedia media = tx.execute(s -> medias.findById(job.getTargetId()).orElse(null));
		if (media == null) {
			return;
		}
		storage.deletePrivate(media.getLargeKey());
		storage.deletePrivate(media.getSmallKey());
		storage.deleteUpload(media.getUploadKey());
	}
}
