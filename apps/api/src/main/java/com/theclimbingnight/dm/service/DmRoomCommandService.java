package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmInviteRequest;
import com.theclimbingnight.dm.dto.DmRenameRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmRoomCommandService {

	/** 만드는 사람을 뺀 단체방 인원 범위. 나까지 최대 100명. */
	private static final int MAX_INVITEES = 99;
	private static final int MIN_INVITEES = 2;
	private static final int MAX_MEMBERS = 100;

	private final UserRepository users;
	private final UserBlockRepository blocks;
	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageWriter writer;
	private final DmRoomResponder responder;
	private final DmAccess access;
	private final ApplicationEventPublisher events;
	private final Clock clock;

	public DmRoomCommandService(UserRepository users, UserBlockRepository blocks, DmRoomRepository rooms,
			DmRoomMemberRepository members, DmMessageWriter writer, DmRoomResponder responder, DmAccess access,
			ApplicationEventPublisher events, Clock clock) {
		this.users = users;
		this.blocks = blocks;
		this.rooms = rooms;
		this.members = members;
		this.writer = writer;
		this.responder = responder;
		this.access = access;
		this.events = events;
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
				// 잠금 순서: 사용자 → 방 → 멤버. 방을 잠근 뒤 다시 읽어 되살린다.
				existing = rooms.findByIdForUpdate(existing.getId())
						.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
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
		return responder.toResponse(locked, created, mineMember);
	}

	/** 단체방에 사람을 들어오게 한다. 이미 활성인 사람은 건너뛰고, 남는 사람이 없으면 아무것도 바꾸지 않는다. */
	@Transactional
	public DmRoomResponse invite(long me, long roomId, DmInviteRequest request) {
		LinkedHashSet<Long> targets = new LinkedHashSet<>(request.userIds());
		targets.remove(me);
		// 잠금 순서: 사용자 행(공유, id 오름차순) → 방. 탈퇴가 진행 중인 사람은 그 커밋을 기다렸다가 탈퇴 상태로 읽혀
		// 거절되므로, 탈퇴한 사람이 활성 멤버로 남지 않는다.
		Map<Long, User> found = targets.isEmpty() ? Map.of()
				: users.findAllByIdForShare(new TreeSet<>(targets)).stream()
						.collect(Collectors.toMap(User::getId, Function.identity()));
		DmRoom room = access.lockRoomAsMember(roomId, me);
		requireGroup(room);
		List<DmRoomMember> all = members.findAllByRoomId(roomId);
		Map<Long, DmRoomMember> byUser = all.stream()
				.collect(Collectors.toMap(DmRoomMember::getUserId, Function.identity()));
		DmRoomMember mine = byUser.get(me);
		targets.removeIf(id -> byUser.get(id) != null && byUser.get(id).isActive());
		if (targets.isEmpty()) {
			return responder.toResponse(room, all, mine);
		}
		for (long id : targets) {
			User target = found.get(id);
			if (target == null || !target.isActive() || blocks.existsBetween(me, id)) {
				throw new BusinessException(ErrorCode.DM_CANNOT_INVITE);
			}
		}
		long activeCount = all.stream().filter(DmRoomMember::isActive).count();
		if (activeCount + targets.size() > MAX_MEMBERS) {
			throw new BusinessException(ErrorCode.DM_ROOM_FULL);
		}
		Instant now = clock.instant();
		long visibleFrom = room.getLastMessageId() == null ? 0 : room.getLastMessageId();
		List<DmRoomMember> result = new ArrayList<>(all);
		for (long id : targets) {
			DmRoomMember row = byUser.get(id);
			if (row != null) {
				row.rejoin(visibleFrom);
			} else {
				result.add(members.save(DmRoomMember.join(roomId, id, visibleFrom, now)));
			}
		}
		writer.append(room, DmMessage.system(roomId, DmSystemKind.INVITED, me, List.copyOf(targets), null));
		events.publishEvent(new DmRoomUpdatedEvent(roomId, Set.of()));
		return responder.toResponse(room, result, mine);
	}

	/** 방에서 나간다. 단체방은 LEFT 메시지를 남기고, 1:1은 그때까지의 대화를 가린다. */
	@Transactional
	public void leave(long me, long roomId) {
		DmRoom room = access.lockRoomAsMember(roomId, me);
		DmRoomMember mine = access.activeMember(roomId, me);
		long last = room.getLastMessageId() == null ? 0 : room.getLastMessageId();
		mine.leave(last, clock.instant());
		if (room.getType() == DmRoomType.DIRECT) {
			mine.resetVisibleFrom(last);
		} else {
			writer.append(room, DmMessage.system(roomId, DmSystemKind.LEFT, me, List.of(), null));
		}
		events.publishEvent(new DmRoomUpdatedEvent(roomId, Set.of(me)));
	}

	/** 단체방 이름을 바꾼다. 빈 값이면 이름을 지운다. 같은 이름이면 아무것도 하지 않는다. */
	@Transactional
	public DmRoomResponse rename(long me, long roomId, DmRenameRequest request) {
		DmRoom room = access.lockRoomAsMember(roomId, me);
		requireGroup(room);
		DmRoomMember mine = access.activeMember(roomId, me);
		String title = request.normalizedTitle();
		if (!Objects.equals(title, room.getTitle())) {
			room.rename(title);
			writer.append(room, DmMessage.system(roomId, DmSystemKind.RENAMED, me, List.of(), title));
			events.publishEvent(new DmRoomUpdatedEvent(roomId, Set.of()));
		}
		return respond(room, mine);
	}

	/** 내 알림 설정만 바꾼다. */
	@Transactional
	public void setMuted(long me, long roomId, boolean muted) {
		if (members.updateMuted(roomId, me, muted) == 0) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
	}

	private static void requireGroup(DmRoom room) {
		if (room.getType() != DmRoomType.GROUP) {
			throw new BusinessException(ErrorCode.DM_NOT_GROUP);
		}
	}

	private DmRoomResponse respond(DmRoom room, DmRoomMember mine) {
		return responder.toResponse(room, members.findAllByRoomId(room.getId()), mine);
	}
}
