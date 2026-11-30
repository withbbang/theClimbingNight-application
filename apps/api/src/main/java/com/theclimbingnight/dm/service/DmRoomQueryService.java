package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.DmCursor;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.dto.DmRoomSummaryResponse;
import com.theclimbingnight.dm.dto.DmSenderResponse;
import com.theclimbingnight.dm.dto.DmUnreadCountResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.repository.DmUnreadCount;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmRoomQueryService {

	private static final int PREVIEW_MEMBERS = 4;
	/** IN 목록이 비면 안 되므로 비었을 때 넣는 자리표시 값. 실제 키·ID와 겹치지 않는다. */
	private static final String NO_DIRECT_KEY = "-";
	private static final long NO_SENDER = -1L;
	private static final int UNREAD_CAP = 100;

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageRepository messages;
	private final UserBlockRepository blocks;
	private final UserRepository users;
	private final UserAvatars avatars;
	private final DmAccess access;
	private final DmMessageMapper mapper;
	private final DmRoomResponder responder;

	public DmRoomQueryService(DmRoomRepository rooms, DmRoomMemberRepository members, DmMessageRepository messages,
			UserBlockRepository blocks, UserRepository users, UserAvatars avatars, DmAccess access,
			DmMessageMapper mapper, DmRoomResponder responder) {
		this.rooms = rooms;
		this.members = members;
		this.messages = messages;
		this.blocks = blocks;
		this.users = users;
		this.avatars = avatars;
		this.access = access;
		this.mapper = mapper;
		this.responder = responder;
	}

	/** 방 정보. 멤버가 아니거나 나갔으면 404. */
	public DmRoomResponse get(long userId, long roomId) {
		DmRoomMember mine = access.activeMember(roomId, userId);
		DmRoom room = rooms.findById(roomId).orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		return responder.toResponse(room, members.findAllByRoomId(roomId), mine);
	}

	public CursorResponse<DmRoomSummaryResponse> list(long userId, String cursor, int size) {
		long beforeId = DmCursor.decode(cursor).orElse(Long.MAX_VALUE);
		List<UserBlock> myBlocks = blocks.findAllByBlockerIdOrderByCreatedAtDesc(userId);
		List<DmRoom> found = rooms.findListedRooms(userId, beforeId, excludedDirectKeys(userId, myBlocks),
				PageRequest.of(0, size + 1));
		boolean more = found.size() > size;
		List<DmRoom> page = more ? found.subList(0, size) : found;
		String next = more ? DmCursor.encode(page.get(page.size() - 1).getLastMessageId()) : null;
		if (page.isEmpty()) {
			return new CursorResponse<>(List.of(), null);
		}
		List<Long> roomIds = page.stream().map(DmRoom::getId).toList();
		Map<Long, List<DmRoomMember>> byRoom = members.findAllByRoomIdIn(roomIds).stream()
				.collect(Collectors.groupingBy(DmRoomMember::getRoomId));
		Map<Long, DmMessageResponse> lastMessages = lastMessages(userId, page);
		List<Long> blockedIds = blockedSenderIds(myBlocks);
		Map<Long, DmSenderResponse> senders = previewSenders(userId, page, byRoom);
		Map<Long, Integer> unreadByRoom = unreadByRoom(userId, roomIds, blockedIds);
		List<DmRoomSummaryResponse> items = page.stream().map(room -> {
			List<DmRoomMember> all = byRoom.getOrDefault(room.getId(), List.of());
			DmRoomMember mine = all.stream().filter(m -> m.getUserId() == userId && m.isActive()).findFirst()
					.orElse(null);
			if (mine == null) {
				return null; // 조회 중에 나간 방은 건너뛴다
			}
			List<DmRoomMember> others = previewOthers(room, all, userId);
			List<DmSenderResponse> preview = others.stream().limit(PREVIEW_MEMBERS)
					.map(m -> senders.get(m.getUserId())).toList();
			int unread = unreadByRoom.getOrDefault(room.getId(), 0);
			return new DmRoomSummaryResponse(room.getId(), room.getType().name(), room.getTitle(),
					activeOthers(all, userId).size() + 1, preview, lastMessages.get(room.getLastMessageId()), unread, mine.isMuted());
		}).filter(java.util.Objects::nonNull).toList();
		return new CursorResponse<>(items, next);
	}

	/** 목록에 나오는 방들의 안 읽은 수 합. */
	public DmUnreadCountResponse unreadCount(long userId) {
		List<UserBlock> myBlocks = blocks.findAllByBlockerIdOrderByCreatedAtDesc(userId);
		List<DmRoom> listed = rooms.findListedRooms(userId, Long.MAX_VALUE, excludedDirectKeys(userId, myBlocks),
				org.springframework.data.domain.Pageable.unpaged());
		if (listed.isEmpty()) {
			return new DmUnreadCountResponse(0);
		}
		int total = unreadByRoom(userId, listed.stream().map(DmRoom::getId).toList(), blockedSenderIds(myBlocks))
				.values().stream().mapToInt(Integer::intValue).sum();
		return new DmUnreadCountResponse(total);
	}

	/** 방별 안 읽은 수(방마다 최대 100). 안 읽은 글이 없는 방은 없다. */
	private Map<Long, Integer> unreadByRoom(long userId, List<Long> roomIds, List<Long> blockedIds) {
		Map<Long, Integer> result = new HashMap<>();
		for (DmUnreadCount row : messages.countUnreadByRoom(userId, roomIds, blockedIds)) {
			result.put(row.getRoomId(), (int) Math.min(row.getCount(), UNREAD_CAP));
		}
		return result;
	}

	private static List<String> excludedDirectKeys(long userId, List<UserBlock> myBlocks) {
		if (myBlocks.isEmpty()) {
			return List.of(NO_DIRECT_KEY);
		}
		return myBlocks.stream().map(b -> Math.min(userId, b.getBlockedId()) + ":" + Math.max(userId, b.getBlockedId()))
				.toList();
	}

	private static List<Long> blockedSenderIds(List<UserBlock> myBlocks) {
		if (myBlocks.isEmpty()) {
			return List.of(NO_SENDER);
		}
		return myBlocks.stream().map(UserBlock::getBlockedId).toList();
	}

	private static List<DmRoomMember> activeOthers(List<DmRoomMember> all, long userId) {
		return all.stream().filter(m -> m.isActive() && m.getUserId() != userId)
				.sorted(Comparator.comparingLong(DmRoomMember::getUserId)).toList();
	}

	/** 미리보기에 쓸 상대. 1:1은 나간 상대도 넣어 방 이름을 붙일 수 있게 하고, 단체방은 활성 멤버만이다. */
	private static List<DmRoomMember> previewOthers(DmRoom room, List<DmRoomMember> all, long userId) {
		if (room.getType() != DmRoomType.DIRECT) {
			return activeOthers(all, userId);
		}
		return all.stream().filter(m -> m.getUserId() != userId)
				.sorted(Comparator.comparingLong(DmRoomMember::getUserId)).toList();
	}

	private Map<Long, DmMessageResponse> lastMessages(long userId, List<DmRoom> page) {
		List<Long> ids = page.stream().map(DmRoom::getLastMessageId).toList();
		List<DmMessage> found = messages.findAllById(ids);
		Map<Long, DmMessageResponse> result = new HashMap<>();
		List<DmMessageResponse> responses = mapper.toResponses(found, userId);
		for (DmMessageResponse r : responses) {
			result.put(r.id(), r);
		}
		return result;
	}

	private Map<Long, DmSenderResponse> previewSenders(long userId, List<DmRoom> page,
			Map<Long, List<DmRoomMember>> byRoom) {
		Set<Long> ids = new LinkedHashSet<>();
		for (DmRoom room : page) {
			previewOthers(room, byRoom.getOrDefault(room.getId(), List.of()), userId).stream().limit(PREVIEW_MEMBERS)
					.forEach(m -> ids.add(m.getUserId()));
		}
		Map<Long, User> byId = users.findAllById(ids).stream()
				.collect(Collectors.toMap(User::getId, Function.identity()));
		Map<Long, ProfileImageUrls> images = avatars.of(ids);
		Map<Long, DmSenderResponse> result = new HashMap<>();
		for (long id : ids) {
			User user = byId.get(id);
			boolean present = user != null && user.isActive();
			result.put(id, new DmSenderResponse(id, present ? user.getNickname() : null,
					present ? UserAvatars.smallUrl(images, id) : null));
		}
		return result;
	}
}
