package com.theclimbingnight.dm.realtime.dto;

/** {@code dm.room.read}의 내용. */
public record DmRoomReadEventData(long roomId, long userId, long lastReadMessageId) {
}
