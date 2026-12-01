package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.moderation.entity.ReportStatus;
import com.theclimbingnight.moderation.entity.ReportTargetType;
import com.theclimbingnight.moderation.repository.ReportRepository;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * DM 사진 정리(REMOVED + 변환본 삭제 작업 + 30일 뒤 원본 삭제). 호출한 쪽 트랜잭션에 참여한다.
 * 잠금 순서: 메시지 행(호출한 쪽이 이미 잠금) → dm_media. 사용자 행은 건드리지 않는다.
 */
@Component
@Transactional(readOnly = true)
public class DmImageCleanup {

	private static final Set<DmMediaStatus> PENDING = Set.of(DmMediaStatus.UPLOADING, DmMediaStatus.PROCESSING);

	private final DmMediaRepository medias;
	private final ReportRepository reports;
	private final MediaJobScheduler scheduler;

	public DmImageCleanup(DmMediaRepository medias, ReportRepository reports, MediaJobScheduler scheduler) {
		this.medias = medias;
		this.reports = reports;
		this.scheduler = scheduler;
	}

	/** 지운 사진 메시지의 사진을 정리한다. 확정 숨김이거나 열린 신고가 있으면 남긴다. 메시지 행은 이미 잠겨 있어야 한다. */
	@Transactional
	public void dropIfDeletedAndUnreported(DmMessage lockedMessage) {
		if (lockedMessage.getType() != DmMessageType.IMAGE || !lockedMessage.isDeleted()
				|| lockedMessage.getStatus() == DmMessageStatus.HIDDEN
				|| reports.existsByTargetTypeAndTargetIdAndStatus(ReportTargetType.DM_MESSAGE, lockedMessage.getId(),
						ReportStatus.OPEN)) {
			return;
		}
		medias.findIdByMessageId(lockedMessage.getId())
				.flatMap(medias::findByIdForUpdate)
				.ifPresent(this::drop);
	}

	/** 탈퇴한 사람의 아직 게시되지 않은 사진(업로드·처리 중, 게시 전 READY)을 정리한다. 게시된 사진은 상대 기록으로 남는다. */
	@Transactional
	public void dropPendingOf(long uploaderId) {
		// id만 읽는다. 엔티티를 먼저 올리면 잠금 읽기가 그 낡은 값을 돌려주고, 사이에 워커가 기록한 원본 경로를 덮어쓴다.
		List<Long> candidates = medias.findIdsByUploaderIdAndStatusIn(uploaderId,
				Set.of(DmMediaStatus.UPLOADING, DmMediaStatus.PROCESSING, DmMediaStatus.READY));
		candidates.forEach(id -> medias.findByIdForUpdate(id)
				.filter(m -> PENDING.contains(m.getStatus())
						|| (m.getStatus() == DmMediaStatus.READY && m.getMessageId() == null))
				.ifPresent(this::drop));
	}

	private void drop(DmMedia media) {
		if (media.getStatus() == DmMediaStatus.REMOVED) {
			return;
		}
		media.markRemoved();
		scheduler.onDmMediaDropped(media);
	}
}
