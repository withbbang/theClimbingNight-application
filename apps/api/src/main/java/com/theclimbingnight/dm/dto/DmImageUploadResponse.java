package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;
import java.util.Map;

/** UPLOADING일 때만 url·headers·expiresAt이 있다. url 전체는 비밀값이다. 로그에 남기지 않는다. */
public record DmImageUploadResponse(long mediaId, String status, String url, Map<String, String> headers,
		OffsetDateTime expiresAt) {

	@Override
	public String toString() {
		return "DmImageUploadResponse[mediaId=" + mediaId + ", status=" + status + ", expiresAt=" + expiresAt + "]";
	}
}
