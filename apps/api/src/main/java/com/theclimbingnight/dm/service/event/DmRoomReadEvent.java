package com.theclimbingnight.dm.service.event;

public record DmRoomReadEvent(long roomId, long userId, long lastReadMessageId) {
}
