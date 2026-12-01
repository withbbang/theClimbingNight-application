package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * 글·사진 보내기가 같이 쓰는 잠금과 확인. 잠금 순서: 사용자 행(공유) → 방 행 → 멤버 행.
 * 호출한 쪽의 트랜잭션에 참여한다.
 */
@Component
public class DmSendGuard {

	/** 잠근 방과, 1:1이면 공유 잠금으로 읽은 상대(없으면 null). */
	public record Locked(DmRoom room, Long partnerId, User partner) {
	}

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmAccess access;
	private final UserRepository users;
	private final UserBlockRepository blocks;

	public DmSendGuard(DmRoomRepository rooms, DmRoomMemberRepository members, DmAccess access, UserRepository users,
			UserBlockRepository blocks) {
		this.rooms = rooms;
		this.members = members;
		this.access = access;
		this.users = users;
		this.blocks = blocks;
	}

	/**
	 * 보낸 사람(1:1이면 상대도, id 오름차순)을 공유 잠금한 뒤 방을 잠그고 활성 멤버인지 본다.
	 * 메시지·사진 INSERT의 FK가 사용자 행에 공유 잠금을 거므로, 탈퇴(사용자 → 방)와 같은 순서가 되게 먼저 잠근다.
	 * 1:1의 두 멤버는 바뀌지 않으므로 방을 잠그기 전의 읽기로 상대를 정해도 된다.
	 */
	public Locked lock(long me, long roomId) {
		Long partnerId = directPartnerId(roomId, me);
		Set<Long> toLock = partnerId == null ? Set.of(me) : Set.of(me, partnerId);
		Map<Long, User> locked = new HashMap<>();
		users.findAllByIdForShare(toLock).forEach(u -> locked.put(u.getId(), u));
		if (locked.get(me) == null || !locked.get(me).isActive()) {
			throw new BusinessException(ErrorCode.AUTH_REQUIRED);
		}
		DmRoom room = access.lockRoomAsMember(roomId, me);
		return new Locked(room, partnerId, partnerId == null ? null : locked.get(partnerId));
	}

	/** 1:1이면 상대가 있고 활성이며 서로 차단하지 않았어야 한다. 단체방은 보지 않는다. */
	public void requireReachable(long me, Locked locked) {
		if (locked.room().getType() != DmRoomType.DIRECT) {
			return;
		}
		User partner = locked.partner();
		if (locked.partnerId() == null || partner == null || !partner.isActive()
				|| blocks.existsBetween(me, locked.partnerId())) {
			throw new BusinessException(ErrorCode.DM_CANNOT_SEND);
		}
	}

	/** 같은 clientMessageId를 다른 대화방이나 다른 종류(글·사진)의 메시지에 이미 썼다. */
	public static BusinessException clientIdReused() {
		return new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED,
				List.of(new ApiResponse.FieldReason("clientMessageId", "이미 다른 메시지에 쓴 값입니다.")));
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
}
