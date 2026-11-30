package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.dto.ReportDmMessageResponse;
import com.theclimbingnight.moderation.repository.DmReportScopeRepository;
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
	private final DmReportScopeRepository scopes;

	public DmReportContext(DmRoomRepository rooms, DmRoomMemberRepository members, DmMessageRepository messages,
			DmMessageMapper mapper, DmReportScopeRepository scopes) {
		this.rooms = rooms;
		this.members = members;
		this.messages = messages;
		this.mapper = mapper;
		this.scopes = scopes;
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
		// 아래 한계는 신고 때 남긴 값이다. 없으면(있어서는 안 된다) 지금의 멤버 행으로 대신한다.
		Optional<Long> lower = scopes.findVisibleFrom(firstReporterId, message.getId());
		if (lower.isPresent() || reporter.isPresent()) {
			long visibleFrom = lower.orElseGet(() -> reporter.get().getVisibleFromMessageId());
			// 위 한계: 지금 나간 상태면 나간 시점까지, 아니면 제한 없음
			long maxId = reporter.map(DmRoomMember::getLeftMessageId).orElse(Long.MAX_VALUE);
			// 단체방을 나갔다가 신고 뒤에 다시 초대됐으면(지금 활성이고 보이는 시작점이 신고 메시지보다 크다) 나가 있던 동안의
			// 메시지는 신고자가 본 적 없다. rejoin()이 나간 시점 정보를 지우므로 지금의 시작점 이하는 뒤쪽 맥락에서 뺀다.
			// 나가기 전에 본 메시지가 빠질 수는 있어도 못 본 메시지가 더해지지는 않는다. 1:1은 다음 메시지에 되살아나 공백이 없다.
			long afterFrom = visibleFrom;
			if (room.getType() == DmRoomType.GROUP && reporter.isPresent() && reporter.get().isActive()
					&& reporter.get().getVisibleFromMessageId() > message.getId()) {
				afterFrom = Math.max(afterFrom, reporter.get().getVisibleFromMessageId());
			}
			before = new ArrayList<>(messages.findContextBefore(message.getRoomId(), visibleFrom, message.getId(),
					PageRequest.of(0, CONTEXT_SIZE)));
			Collections.reverse(before);
			after = messages.findContextAfter(message.getRoomId(), afterFrom, message.getId(), maxId,
					PageRequest.of(0, CONTEXT_SIZE));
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
