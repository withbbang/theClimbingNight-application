package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.dto.DmMemberResponse;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** 방과 멤버 행을 {@link DmRoomResponse}로 바꾼다. 활성 멤버만 담는다. */
@Component
public class DmRoomResponder {

	private final UserRepository users;
	private final UserAvatars avatars;

	public DmRoomResponder(UserRepository users, UserAvatars avatars) {
		this.users = users;
		this.avatars = avatars;
	}

	public DmRoomResponse toResponse(DmRoom room, List<DmRoomMember> all, DmRoomMember mine) {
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
