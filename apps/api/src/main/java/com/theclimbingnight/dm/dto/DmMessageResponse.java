package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;

/** status: VISIBLE | DELETED | HIDDEN_PENDING | HIDDEN. 삭제·숨김이면 body는 null. image는 IMAGE·VISIBLE·지우지 않음·사진 READY일 때만 있다. */
public record DmMessageResponse(long id, long roomId, String type, DmSenderResponse sender, String body,
		DmSystemResponse system, String status, String clientMessageId, OffsetDateTime createdAt,
		DmImageResponse image) {
}
