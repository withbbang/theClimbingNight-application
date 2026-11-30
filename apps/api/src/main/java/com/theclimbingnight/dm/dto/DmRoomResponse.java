package com.theclimbingnight.dm.dto;

import java.util.List;

/** title은 저장된 이름이다(1:1이거나 이름이 없으면 null). members는 활성 멤버만. */
public record DmRoomResponse(long id, String type, String title, List<DmMemberResponse> members, boolean muted,
		long myLastReadMessageId) {
}
