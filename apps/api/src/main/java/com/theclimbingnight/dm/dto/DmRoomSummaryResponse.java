package com.theclimbingnight.dm.dto;

import java.util.List;

/** 대화 목록 한 줄. members는 나를 뺀 활성 멤버 최대 4명(id 오름차순). */
public record DmRoomSummaryResponse(long id, String type, String title, int memberCount,
		List<DmSenderResponse> members, DmMessageResponse lastMessage, int unreadCount, boolean muted) {
}
