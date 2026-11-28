package com.theclimbingnight.feed.dto;

/**
 * READY가 아니거나 글이 숨김 상태면 url·thumbnailUrl·posterUrl은 null이다.
 * 영상은 url이 mp4, posterUrl이 표시용 포스터다. 사진은 posterUrl·durationMs가 null이다.
 */
public record PostMediaResponse(long id, String type, String url, String thumbnailUrl, String posterUrl, int width,
		int height, Integer durationMs) {
}
