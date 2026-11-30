package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.dto.ReportDmMessageResponse;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 운영진이 신고된 메시지를 볼 때 붙이는 앞뒤 맥락. 범위는 첫 신고자가 볼 수 있던 메시지로 자른다(보이는 시작점 초과,
 * 나갔으면 나간 시점까지). 삭제·숨긴 메시지도 본문을 그대로 준다(설계 8장).
 */
@Component
public class DmReportContext {

	static final int CONTEXT_SIZE = 10;

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageRepository messages;
	private final DmMessageMapper mapper;

	public DmReportContext(DmRoomRepository rooms, DmRoomMemberRepository members, DmMessageRepository messages,
			DmMessageMapper mapper) {
		this.rooms = rooms;
		this.members = members;
		this.messages = messages;
		this.mapper = mapper;
	}

	@Transactional(readOnly = true)
	public ReportDmMessageResponse of(long messageId, long firstReporterId) {
		DmMessage message = messages.findById(messageId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		return of(message, firstReporterId);
	}

	/** 방을 미리 읽어 두면(영속성 컨텍스트) 목록에서 메시지마다 방을 다시 조회하지 않는다. */
	@Transactional(readOnly = true)
	public void preloadRooms(Collection<DmMessage> shown) {
		List<Long> roomIds = shown.stream().map(DmMessage::getRoomId).distinct().toList();
		if (!roomIds.isEmpty()) {
			rooms.findAllById(roomIds);
		}
	}

	/** 대상마다 멤버·앞·뒤 조회가 한 번씩이다. */
	@Transactional(readOnly = true)
	public ReportDmMessageResponse of(DmMessage message, long firstReporterId) {
		DmRoom room = rooms.findById(message.getRoomId())
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		Optional<DmRoomMember> reporter = members.findByRoomIdAndUserId(message.getRoomId(), firstReporterId);
		List<DmMessage> before = List.of();
		List<DmMessage> after = List.of();
		if (reporter.isPresent()) {
			DmRoomMember member = reporter.get();
			long maxId = member.getLeftMessageId() == null ? Long.MAX_VALUE : member.getLeftMessageId();
			before = new ArrayList<>(messages.findContextBefore(message.getRoomId(), member.getVisibleFromMessageId(),
					message.getId(), PageRequest.of(0, CONTEXT_SIZE)));
			Collections.reverse(before);
			after = messages.findContextAfter(message.getRoomId(), member.getVisibleFromMessageId(), message.getId(),
					maxId, PageRequest.of(0, CONTEXT_SIZE));
		}
		List<DmMessage> all = new ArrayList<>(before);
		all.add(message);
		all.addAll(after);
		List<DmAdminMessageResponse> responses = mapper.toAdminResponses(all);
		int shown = before.size();
		return new ReportDmMessageResponse(room.getId(), room.getType().name(), responses.get(shown),
				responses.subList(0, shown), responses.subList(shown + 1, responses.size()));
	}
}
