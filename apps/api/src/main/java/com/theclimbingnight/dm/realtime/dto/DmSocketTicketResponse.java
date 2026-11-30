package com.theclimbingnight.dm.realtime.dto;

import java.time.OffsetDateTime;

/** WebSocket 연결용 일회용 티켓. {@code /api/v1/dm/ws?ticket=…}로 30초 안에 한 번 쓴다. */
public record DmSocketTicketResponse(String ticket, OffsetDateTime expiresAt) {
}
