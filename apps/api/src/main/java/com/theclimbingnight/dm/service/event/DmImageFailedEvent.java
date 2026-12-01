package com.theclimbingnight.dm.service.event;

/** 사진을 메시지로 만들지 못했다(워커 최종 실패 또는 게시기가 버림). 올린 사람에게만 알린다. */
public record DmImageFailedEvent(long roomId, long mediaId, long uploaderId, String clientMessageId) {
}
