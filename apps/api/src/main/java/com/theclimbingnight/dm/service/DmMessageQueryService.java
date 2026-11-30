package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.dm.DmCursor;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DmMessageQueryService {

	static final int AFTER_LIMIT = 100;

	private final DmMessageRepository messages;
	private final DmAccess access;
	private final DmMessageMapper mapper;

	public DmMessageQueryService(DmMessageRepository messages, DmAccess access, DmMessageMapper mapper) {
		this.messages = messages;
		this.access = access;
		this.mapper = mapper;
	}

	/** after가 있으면 그 뒤 메시지를 오래된 순으로(size 무시, 최대 100), 없으면 cursor 이전을 최신 순으로 준다. */
	public CursorResponse<DmMessageResponse> list(long userId, long roomId, String cursor, Long after, int size) {
		DmRoomMember member = access.activeMember(roomId, userId);
		long visibleFrom = member.getVisibleFromMessageId();
		if (after != null) {
			List<DmMessage> found = messages.findPageAfter(roomId, visibleFrom, after,
					PageRequest.of(0, AFTER_LIMIT + 1));
			boolean more = found.size() > AFTER_LIMIT;
			List<DmMessage> page = more ? found.subList(0, AFTER_LIMIT) : found;
			String next = more ? String.valueOf(page.get(page.size() - 1).getId()) : null;
			return new CursorResponse<>(mapper.toResponses(page, userId), next);
		}
		long beforeId = DmCursor.decode(cursor).orElse(Long.MAX_VALUE);
		List<DmMessage> found = messages.findPageBefore(roomId, visibleFrom, beforeId, PageRequest.of(0, size + 1));
		boolean more = found.size() > size;
		List<DmMessage> page = more ? found.subList(0, size) : found;
		String next = more ? DmCursor.encode(page.get(page.size() - 1).getId()) : null;
		return new CursorResponse<>(mapper.toResponses(page, userId), next);
	}
}
