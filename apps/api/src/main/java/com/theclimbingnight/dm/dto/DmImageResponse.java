package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;

/** DM 사진 한 장. 주소는 비공개 버킷의 presigned GET이고 urlExpiresAt에 만료된다. */
public record DmImageResponse(long mediaId, int width, int height, String largeUrl, String smallUrl,
		OffsetDateTime urlExpiresAt) {
}
