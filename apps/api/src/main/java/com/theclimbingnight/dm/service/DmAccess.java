package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import org.springframework.stereotype.Component;

/** 방의 활성 멤버만 접근할 수 있게 확인한다. 아니면 존재를 숨기려고 404를 준다. */
@Component
public class DmAccess {

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;

	public DmAccess(DmRoomRepository rooms, DmRoomMemberRepository members) {
		this.rooms = rooms;
		this.members = members;
	}

	/** 방이 없거나 멤버가 아니거나 나갔으면 404. */
	public DmRoomMember activeMember(long roomId, long userId) {
		return members.findByRoomIdAndUserId(roomId, userId).filter(DmRoomMember::isActive)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
	}

	/** 방 행을 잠근 뒤 활성 멤버인지 확인한다(방 → 멤버 순서). 쓰기 흐름은 이 방을 {@link DmMessageWriter}에 넘긴다. */
	public DmRoom lockRoomAsMember(long roomId, long userId) {
		DmRoom room = rooms.findByIdForUpdate(roomId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		activeMember(roomId, userId);
		return room;
	}
}
