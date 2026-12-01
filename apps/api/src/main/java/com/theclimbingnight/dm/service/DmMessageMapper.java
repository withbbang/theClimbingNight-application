package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.dto.DmImageResponse;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmSenderResponse;
import com.theclimbingnight.dm.dto.DmSystemResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmSystemPayload;
import com.theclimbingnight.dm.repository.DmMediaRepository;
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
	private final DmMediaRepository medias;
	private final DmImageUrls imageUrls;

	public DmMessageMapper(UserRepository users, UserAvatars avatars, DmMediaRepository medias,
			DmImageUrls imageUrls) {
		this.users = users;
		this.avatars = avatars;
		this.medias = medias;
		this.imageUrls = imageUrls;
	}

	private record Lookup(Map<Long, User> byId, Map<Long, ProfileImageUrls> images, Map<Long, DmMedia> medias) {
	}

	private Lookup lookup(List<DmMessage> messages) {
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
		Set<Long> mediaIds = new LinkedHashSet<>();
		for (DmMessage m : messages) {
			if (m.getType() == DmMessageType.IMAGE && m.getMediaId() != null) {
				mediaIds.add(m.getMediaId());
			}
		}
		Map<Long, DmMedia> mediaById = mediaIds.isEmpty() ? Map.of()
				: medias.findAllById(mediaIds).stream().collect(Collectors.toMap(DmMedia::getId, Function.identity()));
		return new Lookup(byId, avatars.of(ids), mediaById);
	}

	public List<DmMessageResponse> toResponses(List<DmMessage> messages, long viewerId) {
		Lookup lookup = lookup(messages);
		return messages.stream().map(m -> toResponse(m, viewerId, lookup)).toList();
	}

	/** 운영진용. 지운 메시지와 숨긴 메시지도 본문을 그대로 준다. */
	public List<DmAdminMessageResponse> toAdminResponses(List<DmMessage> messages) {
		Lookup lookup = lookup(messages);
		return messages.stream().map(m -> new DmAdminMessageResponse(m.getId(), m.getType().name(),
				m.getSenderId() == null ? null : sender(m.getSenderId(), lookup.byId(), lookup.images()), m.getBody(),
				system(m.getSystemPayload(), lookup.byId(), lookup.images()), m.getStatus().name(), m.isDeleted(),
				m.getCreatedAt().atOffset(ZoneOffset.UTC), adminImage(m, lookup.medias()))).toList();
	}

	private static DmSystemResponse system(DmSystemPayload payload, Map<Long, User> byId,
			Map<Long, ProfileImageUrls> images) {
		return payload == null ? null
				: new DmSystemResponse(payload.kind().name(),
						payload.actorId() == null ? null : sender(payload.actorId(), byId, images),
						payload.targetIds() == null ? List.of()
								: payload.targetIds().stream().map(id -> sender(id, byId, images)).toList(),
						payload.title());
	}

	private DmImageResponse memberImage(DmMessage m, boolean visible, Map<Long, DmMedia> medias) {
		if (!visible || m.getType() != DmMessageType.IMAGE || m.getMediaId() == null) {
			return null;
		}
		DmMedia media = medias.get(m.getMediaId());
		if (media == null || media.getStatus() != DmMediaStatus.READY) {
			return null;
		}
		return imageUrls.of(media, DmImageUrls.MEMBER_TTL).orElse(null);
	}

	/** 운영진은 지웠거나 숨긴 사진도 5분 동안 본다. 정리된(REMOVED) 사진만 뺀다. */
	private DmImageResponse adminImage(DmMessage m, Map<Long, DmMedia> medias) {
		if (m.getType() != DmMessageType.IMAGE || m.getMediaId() == null) {
			return null;
		}
		DmMedia media = medias.get(m.getMediaId());
		if (media == null || media.getStatus() == DmMediaStatus.REMOVED) {
			return null;
		}
		return imageUrls.of(media, DmImageUrls.ADMIN_TTL).orElse(null);
	}

	private DmMessageResponse toResponse(DmMessage m, long viewerId, Lookup lookup) {
		Map<Long, User> byId = lookup.byId();
		Map<Long, ProfileImageUrls> images = lookup.images();
		boolean deleted = m.isDeleted();
		String status = deleted ? "DELETED" : m.getStatus().name();
		boolean showBody = !deleted && m.getStatus() == DmMessageStatus.VISIBLE;
		boolean mine = m.getSenderId() != null && m.getSenderId() == viewerId;
		DmSystemPayload payload = m.getSystemPayload();
		DmSystemResponse system = system(payload, byId, images);
		return new DmMessageResponse(m.getId(), m.getRoomId(), m.getType().name(),
				m.getSenderId() == null ? null : sender(m.getSenderId(), byId, images),
				showBody ? m.getBody() : null, system, status, mine ? m.getClientMessageId() : null,
				m.getCreatedAt().atOffset(ZoneOffset.UTC), memberImage(m, showBody, lookup.medias()));
	}

	private static DmSenderResponse sender(long id, Map<Long, User> byId, Map<Long, ProfileImageUrls> images) {
		User user = byId.get(id);
		boolean present = user != null && user.isActive();
		return new DmSenderResponse(id, present ? user.getNickname() : null,
				present ? UserAvatars.smallUrl(images, id) : null);
	}
}
