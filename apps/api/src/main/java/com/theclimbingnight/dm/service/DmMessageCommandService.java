package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ConstraintViolations;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmMessageCommandService {

	private final DmMessageRepository messages;
	private final DmRoomMemberRepository members;
	private final DmRoomRepository rooms;
	private final DmAccess access;
	private final DmMessageWriter writer;
	private final DmRateLimiter rateLimiter;
	private final DmMessageMapper mapper;
	private final UserRepository users;
	private final UserBlockRepository blocks;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public DmMessageCommandService(DmMessageRepository messages, DmRoomMemberRepository members, DmRoomRepository rooms,
			DmAccess access, DmMessageWriter writer, DmRateLimiter rateLimiter, DmMessageMapper mapper, UserRepository users,
			UserBlockRepository blocks, ApplicationEventPublisher events, Clock clock) {
		this.messages = messages;
		this.members = members;
		this.rooms = rooms;
		this.access = access;
		this.writer = writer;
		this.rateLimiter = rateLimiter;
		this.mapper = mapper;
		this.users = users;
		this.blocks = blocks;
		this.events = events;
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
		rateLimiter.acquire(me);
		// 메시지 INSERT의 sender FK가 사용자 행에 공유 잠금을 거므로, 탈퇴(사용자 → 방)와 같은 순서가 되게 먼저 잠근다.
		// 1:1은 상대도 함께(id 오름차순) 잠가, 동시에 탈퇴하는 상대를 부활시키지 않고 최신 상태로 판정한다.
		// 1:1의 두 멤버는 바뀌지 않으므로 방을 잠그기 전의 읽기로 상대를 정해도 된다.
		Long partnerId = directPartnerId(roomId, me);
		Set<Long> toLock = partnerId == null ? Set.of(me) : Set.of(me, partnerId);
		Map<Long, User> locked = new HashMap<>();
		users.findAllByIdForShare(toLock).forEach(u -> locked.put(u.getId(), u));
		if (locked.get(me) == null || !locked.get(me).isActive()) {
			throw new BusinessException(ErrorCode.AUTH_REQUIRED);
		}
		DmRoom room = access.lockRoomAsMember(roomId, me);
		existing = messages.findBySenderIdAndClientMessageId(me, request.clientMessageId());
		if (existing.isPresent()) {
			return replay(existing.get(), me, roomId);
		}
		if (room.getType() == DmRoomType.DIRECT) {
			requireDirectPartnerReachable(me, partnerId, locked.get(partnerId));
		}
		DmMessage saved;
		try {
			saved = writer.append(room, DmMessage.text(roomId, me, request.normalizedBody(), request.clientMessageId()));
		} catch (DataIntegrityViolationException e) {
			if (ConstraintViolations.violated(e).contains("uk_dm_messages_sender_client")) {
				// 같은 방의 동시 전송은 방 잠금과 재확인이 막는다. 여기까지 오는 건 같은 ID를 다른 방에 쓴 경우다.
				// 이 트랜잭션은 이미 롤백 전용이라 이어서 조회할 수 없고, 다시 보내면 위 규칙으로 처리된다.
				throw clientIdReused();
			}
			throw e;
		}
		return respond(saved, me);
	}

	/** 이미 보낸 메시지를 돌려준다. 같은 방이고 지금도 활성 멤버일 때만. */
	private DmMessageResponse replay(DmMessage existing, long me, long roomId) {
		if (existing.getRoomId() != roomId) {
			throw clientIdReused();
		}
		access.activeMember(roomId, me);
		return respond(existing, me);
	}

	private static BusinessException clientIdReused() {
		return new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED,
				List.of(new ApiResponse.FieldReason("clientMessageId", "이미 다른 대화방에 보낸 메시지입니다.")));
	}

	/** 내 글을 지운다(본문은 남기고 deleted_at만 찍는다). 이미 지웠으면 아무 일도 하지 않는다. 메시지 행만 잠근다. */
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
		events.publishEvent(new DmMessageUpdatedEvent(message.getRoomId(), message.getId()));
	}

	/** 1:1이면 상대 id, 아니면 null. 잠그지 않고 읽는다(1:1의 멤버 쌍은 바뀌지 않는다). */
	private Long directPartnerId(long roomId, long me) {
		DmRoom room = rooms.findById(roomId).orElse(null);
		if (room == null || room.getType() != DmRoomType.DIRECT) {
			return null;
		}
		return members.findAllByRoomId(roomId).stream().map(DmRoomMember::getUserId).filter(id -> id != me)
				.findFirst().orElse(null);
	}

	/** partner는 공유 잠금으로 읽은 행이다. */
	private void requireDirectPartnerReachable(long me, Long partnerId, User partner) {
		if (partnerId == null || partner == null || !partner.isActive() || blocks.existsBetween(me, partnerId)) {
			throw new BusinessException(ErrorCode.DM_CANNOT_SEND);
		}
	}

	private DmMessageResponse respond(DmMessage message, long viewerId) {
		return mapper.toResponses(List.of(message), viewerId).get(0);
	}
}
