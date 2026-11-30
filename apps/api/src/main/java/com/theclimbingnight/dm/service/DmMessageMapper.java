package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmSenderResponse;
import com.theclimbingnight.dm.dto.DmSystemResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmSystemPayload;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.ZoneOffset;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** 메시지 엔티티를 응답으로 바꾼다. 보낸 사람·시스템 메시지의 사용자는 한 번에 조회한다. */
@Component
public class DmMessageMapper {

	private final UserRepository users;
	private final UserAvatars avatars;

	public DmMessageMapper(UserRepository users, UserAvatars avatars) {
		this.users = users;
		this.avatars = avatars;
	}

	public List<DmMessageResponse> toResponses(List<DmMessage> messages, long viewerId) {
		Set<Long> ids = new LinkedHashSet<>();
		for (DmMessage m : messages) {
			if (m.getSenderId() != null) {
				ids.add(m.getSenderId());
			}
			DmSystemPayload payload = m.getSystemPayload();
			if (payload != null) {
				if (payload.actorId() != null) {
					ids.add(payload.actorId());
				}
				if (payload.targetIds() != null) {
					ids.addAll(payload.targetIds());
				}
			}
		}
		Map<Long, User> byId = users.findAllById(ids).stream()
				.collect(Collectors.toMap(User::getId, Function.identity()));
		Map<Long, ProfileImageUrls> images = avatars.of(ids);
		return messages.stream().map(m -> toResponse(m, viewerId, byId, images)).toList();
	}

	private DmMessageResponse toResponse(DmMessage m, long viewerId, Map<Long, User> byId,
			Map<Long, ProfileImageUrls> images) {
		boolean deleted = m.isDeleted();
		String status = deleted ? "DELETED" : m.getStatus().name();
		boolean showBody = !deleted && m.getStatus() == DmMessageStatus.VISIBLE;
		boolean mine = m.getSenderId() != null && m.getSenderId() == viewerId;
		DmSystemPayload payload = m.getSystemPayload();
		DmSystemResponse system = payload == null ? null
				: new DmSystemResponse(payload.kind().name(),
						payload.actorId() == null ? null : sender(payload.actorId(), byId, images),
						payload.targetIds() == null ? List.of()
								: payload.targetIds().stream().map(id -> sender(id, byId, images)).toList(),
						payload.title());
		return new DmMessageResponse(m.getId(), m.getRoomId(), m.getType().name(),
				m.getSenderId() == null ? null : sender(m.getSenderId(), byId, images),
				showBody ? m.getBody() : null, system, status, mine ? m.getClientMessageId() : null,
				m.getCreatedAt().atOffset(ZoneOffset.UTC));
	}

	private static DmSenderResponse sender(long id, Map<Long, User> byId, Map<Long, ProfileImageUrls> images) {
		User user = byId.get(id);
		boolean present = user != null && user.isActive();
		return new DmSenderResponse(id, present ? user.getNickname() : null,
				present ? UserAvatars.smallUrl(images, id) : null);
	}
}
