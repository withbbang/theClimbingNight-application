package com.theclimbingnight.dm.dto;

import java.time.OffsetDateTime;

/** DM 사진 한 장. 주소는 비공개 버킷의 presigned GET이고 urlExpiresAt에 만료된다. 주소는 로그에 남기지 않는다. */
public record DmImageResponse(long mediaId, int width, int height, String largeUrl, String smallUrl,
		OffsetDateTime urlExpiresAt) {

	/** 주소 전체는 비밀값이다. 로그에 남지 않게 뺀다. */
	@Override
	public String toString() {
		return "DmImageResponse[mediaId=" + mediaId + ", width=" + width + ", height=" + height + ", urlExpiresAt="
				+ urlExpiresAt + "]";
	}
}
