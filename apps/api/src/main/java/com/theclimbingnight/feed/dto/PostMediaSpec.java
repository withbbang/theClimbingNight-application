package com.theclimbingnight.feed.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record PostMediaSpec(
		@NotNull String contentType,
		long byteSize,
		@Positive int width,
		@Positive int height,
		Integer durationMs) {

	public static final String IMAGE_TYPE = "image/jpeg";
	public static final String VIDEO_TYPE = "video/mp4";
	public static final long MAX_IMAGE_BYTES = 15_728_640L;
	public static final long MAX_VIDEO_BYTES = 157_286_400L;
	public static final int MAX_VIDEO_DURATION_MS = 180_500;

	public boolean isVideo() {
		return VIDEO_TYPE.equals(contentType);
	}

	/** 형식별로 크기와 길이를 본다. 사진은 길이가 없어야 하고 영상은 길이가 있어야 한다. */
	@AssertTrue(message = "image/jpeg 또는 video/mp4만 올릴 수 있고, 크기와 길이가 한도 안이어야 합니다.")
	public boolean isValidForType() {
		if (contentType == null) {
			return true;
		}
		if (IMAGE_TYPE.equals(contentType)) {
			return durationMs == null && byteSize >= 1 && byteSize <= MAX_IMAGE_BYTES;
		}
		if (VIDEO_TYPE.equals(contentType)) {
			return durationMs != null && durationMs >= 1 && durationMs <= MAX_VIDEO_DURATION_MS && byteSize >= 1
					&& byteSize <= MAX_VIDEO_BYTES;
		}
		return false;
	}
}
