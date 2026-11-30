package com.theclimbingnight.dm.service.event;

public record DmMessageCreatedEvent(long roomId, long messageId) {
}
