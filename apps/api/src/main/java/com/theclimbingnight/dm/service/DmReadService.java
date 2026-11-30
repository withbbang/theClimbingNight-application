package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmReadService {

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmAccess access;
	private final ApplicationEventPublisher events;

	public DmReadService(DmRoomRepository rooms, DmRoomMemberRepository members, DmAccess access,
			 ApplicationEventPublisher events) {
		this.rooms = rooms;
		this.members = members;
		this.access = access;
		this.events = events;
	}

	/** 읽은 곳을 앞으로만 옮긴다. 값은 visibleFrom 초과, 방의 마지막 메시지 이하여야 한다. 바뀐 때만 이벤트를 낸다. */
	@Transactional
	public void read(long userId, long roomId, long lastReadMessageId) {
		DmRoomMember member = access.activeMember(roomId, userId);
		DmRoom room = rooms.findById(roomId).orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		long last = room.getLastMessageId() == null ? 0 : room.getLastMessageId();
		if (lastReadMessageId <= member.getVisibleFromMessageId() || lastReadMessageId > last) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED,
					List.of(new ApiResponse.FieldReason("lastReadMessageId", "읽을 수 있는 범위를 벗어났습니다.")));
		}
		if (members.advanceLastRead(roomId, userId, lastReadMessageId) == 1) {
			events.publishEvent(new DmRoomReadEvent(roomId, userId, lastReadMessageId));
		}
	}
}
