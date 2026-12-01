package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.FailureSummary;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.media.job.MediaJobScheduler;
import java.util.List;
import java.util.function.LongPredicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 워커가 READY로 만든 DM 사진을 IMAGE 메시지로 게시하고, FAILED 사진은 올린 사람에게 한 번 알린다. 사진마다 트랜잭션을
 * 따로 써서 한 장의 실패가 다른 사진을 막지 않는다. 메시지는 {@link DmMessageWriter#append}로만 넣는다.
 * <p>잠금 순서: 사용자(공유, 보낸 사람·1:1 상대 id 오름차순) → 방 → dm_media. 지금 보낼 수 없는 사진(올린 사람 비활성,
 * 활성 멤버 아님, 1:1 상대 없음·비활성·차단, 같은 clientMessageId 메시지가 이미 있음)은 REMOVED로 버리고 알린다.
 * 워커 프로필은 {@code app.scheduling.enabled=false}라 빈이 떠도 돌지 않는다.
 */
@Component
public class DmImagePoster {

	private static final Logger log = LoggerFactory.getLogger(DmImagePoster.class);
	static final int BATCH = 50;

	private final DmMediaRepository medias;
	private final DmMessageRepository messages;
	private final DmSendGuard guard;
	private final DmMessageWriter writer;
	private final MediaJobScheduler scheduler;
	private final ApplicationEventPublisher events;
	private final TransactionTemplate tx;

	public DmImagePoster(DmMediaRepository medias, DmMessageRepository messages, DmSendGuard guard,
			DmMessageWriter writer, MediaJobScheduler scheduler, ApplicationEventPublisher events,
			TransactionTemplate tx) {
		this.medias = medias;
		this.messages = messages;
		this.guard = guard;
		this.writer = writer;
		this.scheduler = scheduler;
		this.events = events;
		this.tx = tx;
	}

	@Scheduled(fixedDelay = 2_000)
	public void run() {
		publishReady();
		notifyFailed();
	}

	/** READY이고 메시지가 없는 사진을 오래된 순으로 50개까지 게시한다. 게시한 수를 돌려준다. */
	public int publishReady() {
		return forEach("게시", medias.findReadyUnpostedIds(PageRequest.of(0, BATCH)), this::post);
	}

	public void publishOne(long mediaId) {
		post(mediaId);
	}

	/** FAILED이고 아직 알리지 않은 사진을 50개까지 알린다. 알린 수를 돌려준다. */
	public int notifyFailed() {
		return forEach("실패 알림", medias.findFailedUnnotifiedIds(PageRequest.of(0, BATCH)), this::notifyOne);
	}

	private int forEach(String action, List<Long> ids, LongPredicate each) {
		int done = 0;
		for (long id : ids) {
			try {
				if (each.test(id)) {
					done++;
				}
			} catch (RuntimeException e) {
				log.warn("DM 사진 {} 실패 mediaId={} failure={}", action, id, FailureSummary.of(e));
			}
		}
		return done;
	}

	/** 한 트랜잭션. 게시했으면 true. */
	private boolean post(long mediaId) {
		Boolean posted = tx.execute(status -> {
			DmMediaRepository.Owner owner = medias.findOwnerById(mediaId).orElse(null);
			if (owner == null) {
				return false;
			}
			long uploaderId = owner.getUploaderId();
			DmSendGuard.Checked checked = guard.lockForPost(uploaderId, owner.getRoomId());
			DmMedia media = medias.findByIdForUpdate(mediaId).orElse(null);
			if (media == null || media.getStatus() != DmMediaStatus.READY || media.getMessageId() != null) {
				return false;
			}
			// 다른 방 잠금으로 같은 clientMessageId의 글이 먼저 들어갔을 수 있다. UNIQUE 위반은 트랜잭션을 롤백 전용으로
			// 만드므로 넣기 전에 본다. 공유 잠금끼리는 막지 않아 다른 방 글 보내기가 이 확인과 INSERT 사이에 커밋할 수 있다.
			// 그러면 이번 INSERT는 UNIQUE 위반으로 롤백되고(경고 로그), 다음 실행의 이 확인이 사진을 REMOVED로 정리한다.
			boolean clientIdTaken = messages
					.findBySenderIdAndClientMessageId(uploaderId, media.getClientMessageId()).isPresent();
			if (!checked.sendable() || clientIdTaken) {
				drop(media);
				return false;
			}
			DmMessage saved = writer.append(checked.room(),
					DmMessage.image(media.getRoomId(), uploaderId, media.getId(), media.getClientMessageId()));
			media.attachMessage(saved.getId());
			return true;
		});
		return Boolean.TRUE.equals(posted);
	}

	private void drop(DmMedia media) {
		media.markRemoved();
		scheduler.onDmMediaDropped(media);
		events.publishEvent(failed(media));
	}

	private boolean notifyOne(long mediaId) {
		Boolean notified = tx.execute(status -> {
			DmMedia media = medias.findByIdForUpdate(mediaId).orElse(null);
			if (media == null || media.getStatus() != DmMediaStatus.FAILED || media.isFailureNotified()) {
				return false;
			}
			media.markFailureNotified();
			events.publishEvent(failed(media));
			return true;
		});
		return Boolean.TRUE.equals(notified);
	}

	private static DmImageFailedEvent failed(DmMedia media) {
		return new DmImageFailedEvent(media.getRoomId(), media.getId(), media.getUploaderId(),
				media.getClientMessageId());
	}
}
