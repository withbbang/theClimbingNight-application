package com.theclimbingnight.dm.realtime.dto;

/** {@code dm.room.updated}의 내용. 앱은 방 정보를 다시 불러온다. */
public record DmRoomUpdatedEventData(long roomId) {
}
