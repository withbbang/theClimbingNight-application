package com.theclimbingnight.dm.service.event;

public record DmMessageUpdatedEvent(long roomId, long messageId) {
}
