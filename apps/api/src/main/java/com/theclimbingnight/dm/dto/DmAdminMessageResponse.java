package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;

/** 운영진용 메시지. 지웠거나 숨겨도 body가 있다. status는 숨김 상태(VISIBLE | HIDDEN_PENDING | HIDDEN)이고 삭제 여부는 deleted로 따로 준다. */
public record DmAdminMessageResponse(long id, String type, DmSenderResponse sender, String body,
		DmSystemResponse system, String status, boolean deleted, OffsetDateTime createdAt,
		DmImageResponse image) {
}
