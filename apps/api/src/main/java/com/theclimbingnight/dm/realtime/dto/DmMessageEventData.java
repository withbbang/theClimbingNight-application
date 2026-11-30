package com.theclimbingnight.dm.realtime.dto;

import com.theclimbingnight.dm.dto.DmMessageResponse;

/** {@code dm.message.created}·{@code dm.message.updated}의 내용. message는 REST 응답과 같은 모양이다. */
public record DmMessageEventData(long roomId, DmMessageResponse message) {
}
