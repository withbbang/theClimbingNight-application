package com.theclimbingnight.dm.realtime.dto;

/** WebSocket으로 보내는 글 이벤트의 봉투. {@code {"type":"dm.message.created","data":{…}}}. */
public record DmSocketEvent(String type, Object data) {
}
