package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import java.time.Clock;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 모든 DM 메시지(글·사진·시스템)가 들어가는 단 하나의 경로. */
@Service
@Transactional(readOnly = true)
public class DmMessageWriter {

	private final DmMessageRepository messages;
	private final DmRoomMemberRepository members;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public DmMessageWriter(DmMessageRepository messages, DmRoomMemberRepository members,
			ApplicationEventPublisher events, Clock clock) {
		this.messages = messages;
		this.members = members;
		this.events = events;
		this.clock = clock;
	}

	/**
	 * 메시지를 저장하고 방의 마지막 메시지를 옮긴다. 보낸 사람은 읽음 처리하고, 1:1이면 나간 상대의 나감 표시를 지운다
	 * (visibleFrom은 그대로).
	 *
	 * <p>반드시 {@code DmRoomRepository.findByIdForUpdate}로 잠근 방만 받는다. 방 행 잠금이 메시지 ID 순서와
	 * lastMessageId 갱신을 직렬화한다. 잠금 순서는 방 → 멤버 → 메시지.
	 */
	@Transactional
	public DmMessage append(DmRoom lockedRoom, DmMessage message) {
		DmMessage saved = messages.save(message);
		lockedRoom.recordMessage(saved.getId(), clock.instant());
		for (DmRoomMember member : members.findAllByRoomId(lockedRoom.getId())) {
			if (saved.getSenderId() != null && saved.getSenderId().equals(member.getUserId())) {
				member.markRead(saved.getId());
			} else if (lockedRoom.getType() == DmRoomType.DIRECT && !member.isActive()) {
				member.revive();
			}
		}
		events.publishEvent(new DmMessageCreatedEvent(lockedRoom.getId(), saved.getId()));
		return saved;
	}
}
