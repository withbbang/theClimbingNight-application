package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;

/** status: VISIBLE | DELETED | HIDDEN_PENDING | HIDDEN. 삭제·숨김이면 body는 null. */
public record DmMessageResponse(long id, long roomId, String type, DmSenderResponse sender, String body,
		DmSystemResponse system, String status, String clientMessageId, OffsetDateTime createdAt) {
}
