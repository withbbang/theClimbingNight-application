package com.theclimbingnight.dm.realtime.dto;

/** {@code dm.image.failed}의 내용. */
public record DmImageFailedEventData(long roomId, long mediaId, String clientMessageId) {
}
