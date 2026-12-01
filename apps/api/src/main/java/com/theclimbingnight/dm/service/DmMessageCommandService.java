package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ConstraintViolations;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmMessageCommandService {

	private final DmMessageRepository messages;
	private final DmMediaRepository medias;
	private final DmAccess access;
	private final DmSendGuard guard;
	private final DmMessageWriter writer;
	private final DmRateLimiter rateLimiter;
	private final DmMessageMapper mapper;
	private final ApplicationEventPublisher events;
	private final DmImageCleanup cleanup;
	private final Clock clock;

	public DmMessageCommandService(DmMessageRepository messages, DmMediaRepository medias, DmAccess access,
			DmSendGuard guard, DmMessageWriter writer, DmRateLimiter rateLimiter, DmMessageMapper mapper,
			ApplicationEventPublisher events, DmImageCleanup cleanup, Clock clock) {
		this.messages = messages;
		this.medias = medias;
		this.access = access;
		this.guard = guard;
		this.writer = writer;
		this.rateLimiter = rateLimiter;
		this.mapper = mapper;
		this.events = events;
		this.cleanup = cleanup;
		this.clock = clock;
	}

	/**
	 * 글을 보낸다. 같은 clientMessageId로 다시 보내면 처음 메시지를 그대로 돌려준다(제한기도 거치지 않는다).
	 * 잠금 순서: 사용자 행(공유) → 방 행 → 멤버 행 → 메시지 행.
	 */
	@Transactional
	public DmMessageResponse send(long me, long roomId, DmTextSendRequest request) {
		Optional<DmMessage> existing = messages.findBySenderIdAndClientMessageId(me, request.clientMessageId());
		if (existing.isPresent()) {
			return replay(existing.get(), me, roomId);
		}
		requireNotPhotoId(me, request.clientMessageId());
		rateLimiter.acquire(me);
		DmSendGuard.Locked locked = guard.lock(me, roomId);
		DmRoom room = locked.room();
		existing = messages.findBySenderIdAndClientMessageId(me, request.clientMessageId());
		if (existing.isPresent()) {
			return replay(existing.get(), me, roomId);
		}
		requireNotPhotoId(me, request.clientMessageId());
		guard.requireReachable(me, locked);
		DmMessage saved;
		try {
			saved = writer.append(room, DmMessage.text(roomId, me, request.normalizedBody(), request.clientMessageId()));
		} catch (DataIntegrityViolationException e) {
			if (ConstraintViolations.violated(e).contains("uk_dm_messages_sender_client")) {
				// 같은 방의 동시 전송은 방 잠금과 재확인이 막는다. 여기까지 오는 건 같은 ID를 다른 방에 쓴 경우다.
				// 이 트랜잭션은 이미 롤백 전용이라 이어서 조회할 수 없고, 다시 보내면 위 규칙으로 처리된다.
				throw DmSendGuard.clientIdReused();
			}
			throw e;
		}
		return respond(saved, me);
	}

	/** 같은 값으로 시작한 사진이 있으면 400. 게시기가 넣을 IMAGE 메시지가 UNIQUE에 걸리지 않게 한다. */
	private void requireNotPhotoId(long me, String clientMessageId) {
		if (medias.findByUploaderIdAndClientMessageId(me, clientMessageId).isPresent()) {
			throw DmSendGuard.clientIdReused();
		}
	}

	/** 이미 보낸 메시지를 돌려준다. 같은 방이고 지금도 활성 멤버일 때만. */
	private DmMessageResponse replay(DmMessage existing, long me, long roomId) {
		if (existing.getRoomId() != roomId) {
			throw DmSendGuard.clientIdReused();
		}
		access.activeMember(roomId, me);
		return respond(existing, me);
	}

	/** 내 글을 지운다(본문은 남기고 deleted_at만 찍는다). 이미 지웠으면 아무 일도 하지 않는다. 메시지 행을 잠그고, 사진 메시지면 이어서 dm_media 행을 잠근다. */
	@Transactional
	public void delete(long me, long messageId) {
		DmMessage message = messages.findByIdForUpdate(messageId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		access.activeMember(message.getRoomId(), me);
		if (message.getType() == DmMessageType.SYSTEM || message.getSenderId() == null
				|| message.getSenderId() != me) {
			throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
		}
		if (message.isDeleted()) {
			return;
		}
		message.delete(clock.instant());
		cleanup.dropIfDeletedAndUnreported(message);
		events.publishEvent(new DmMessageUpdatedEvent(message.getRoomId(), message.getId()));
	}

	private DmMessageResponse respond(DmMessage message, long viewerId) {
		return mapper.toResponses(List.of(message), viewerId).get(0);
	}
}
