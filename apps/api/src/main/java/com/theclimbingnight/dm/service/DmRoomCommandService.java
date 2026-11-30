package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmMemberResponse;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmRoomCommandService {

	/** 만드는 사람을 뺀 단체방 인원 범위. 나까지 최대 100명. */
	private static final int MAX_INVITEES = 99;
	private static final int MIN_INVITEES = 2;

	private final UserRepository users;
	private final UserBlockRepository blocks;
	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageWriter writer;
	private final UserAvatars avatars;
	private final Clock clock;

	public DmRoomCommandService(UserRepository users, UserBlockRepository blocks, DmRoomRepository rooms,
			DmRoomMemberRepository members, DmMessageWriter writer, UserAvatars avatars, Clock clock) {
		this.users = users;
		this.blocks = blocks;
		this.rooms = rooms;
		this.members = members;
		this.writer = writer;
		this.avatars = avatars;
		this.clock = clock;
	}

	public record OpenResult(DmRoomResponse room, boolean created) {
	}

	/**
	 * 1:1 방을 열거나 만든다. 잠금 순서: 사용자 행(id 오름차순) → 방. 두 사용자를 잠그면 같은 쌍의 동시 요청이
	 * 직렬화되므로 directKey 중복 위반을 잡을 필요가 없다.
	 */
	@Transactional
	public OpenResult openDirect(long me, long userId) {
		if (me == userId) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		User low = users.findByIdForUpdate(Math.min(me, userId)).orElse(null);
		User high = users.findByIdForUpdate(Math.max(me, userId)).orElse(null);
		User mine = me < userId ? low : high;
		User other = me < userId ? high : low;
		if (mine == null || !mine.isActive()) {
			throw new BusinessException(ErrorCode.AUTH_REQUIRED);
		}
		if (other == null || !other.isActive() || blocks.existsBetween(me, userId)) {
			throw new BusinessException(ErrorCode.DM_CANNOT_SEND);
		}
		Instant now = clock.instant();
		String key = Math.min(me, userId) + ":" + Math.max(me, userId);
		DmRoom existing = rooms.findByDirectKey(key).orElse(null);
		if (existing != null) {
			DmRoomMember mineMember = members.findByRoomIdAndUserId(existing.getId(), me)
					.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
			if (!mineMember.isActive()) {
				mineMember.revive();
			}
			return new OpenResult(respond(existing, mineMember), false);
		}
		DmRoom room = rooms.save(DmRoom.direct(me, userId, me));
		DmRoomMember mineMember = members.save(DmRoomMember.join(room.getId(), me, 0, now));
		members.save(DmRoomMember.join(room.getId(), userId, 0, now));
		return new OpenResult(respond(room, mineMember), true);
	}

	@Transactional
	public DmRoomResponse createGroup(long me, DmGroupCreateRequest request) {
		LinkedHashSet<Long> invitees = new LinkedHashSet<>(request.memberIds());
		invitees.remove(me);
		if (invitees.size() < MIN_INVITEES) {
			throw new BusinessException(ErrorCode.DM_GROUP_TOO_SMALL);
		}
		if (invitees.size() > MAX_INVITEES) {
			throw new BusinessException(ErrorCode.DM_ROOM_FULL);
		}
		Set<Long> all = new TreeSet<>(invitees);
		all.add(me);
		Map<Long, User> found = users.findAllByIdForShare(all).stream()
				.collect(Collectors.toMap(User::getId, Function.identity()));
		User mine = found.get(me);
		if (mine == null || !mine.isActive()) {
			throw new BusinessException(ErrorCode.AUTH_REQUIRED);
		}
		for (long id : invitees) {
			User invitee = found.get(id);
			if (invitee == null || !invitee.isActive() || blocks.existsBetween(me, id)) {
				throw new BusinessException(ErrorCode.DM_CANNOT_INVITE);
			}
		}
		Instant now = clock.instant();
		DmRoom room = rooms.save(DmRoom.group(request.normalizedTitle(), me));
		List<DmRoomMember> created = new ArrayList<>();
		DmRoomMember mineMember = members.save(DmRoomMember.join(room.getId(), me, 0, now));
		created.add(mineMember);
		for (long id : invitees) {
			created.add(members.save(DmRoomMember.join(room.getId(), id, 0, now)));
		}
		// 메시지는 항상 방 행을 잠근 채로 넣는다(DmMessageWriter 계약).
		DmRoom locked = rooms.findByIdForUpdate(room.getId())
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		writer.append(locked,
				DmMessage.system(locked.getId(), DmSystemKind.CREATED, me, List.copyOf(invitees), null));
		return toResponse(locked, created, mineMember);
	}

	private DmRoomResponse respond(DmRoom room, DmRoomMember mine) {
		return toResponse(room, members.findAllByRoomId(room.getId()), mine);
	}

	private DmRoomResponse toResponse(DmRoom room, List<DmRoomMember> all, DmRoomMember mine) {
		List<DmRoomMember> active = all.stream().filter(DmRoomMember::isActive).toList();
		List<Long> ids = active.stream().map(DmRoomMember::getUserId).toList();
		Map<Long, User> byId = users.findAllById(ids).stream()
				.collect(Collectors.toMap(User::getId, Function.identity()));
		Map<Long, ProfileImageUrls> images = avatars.of(ids);
		List<DmMemberResponse> memberResponses = active.stream().map(m -> {
			User user = byId.get(m.getUserId());
			boolean present = user != null && user.isActive();
			return new DmMemberResponse(m.getUserId(), present ? user.getNickname() : null,
					present ? UserAvatars.smallUrl(images, m.getUserId()) : null, m.getLastReadMessageId());
		}).toList();
		return new DmRoomResponse(room.getId(), room.getType().name(), room.getTitle(), memberResponses,
				mine.isMuted(), mine.getLastReadMessageId());
	}
}
