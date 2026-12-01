package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/** 앱이 준비한 JPEG 한 장. 크기 상한은 앱 MAX_PHOTO_BYTES(15MB)와 같다. */
public record DmImageStartRequest(@NotNull @Pattern(regexp = "^[0-9a-fA-F-]{36}$") String clientMessageId,
		@NotNull @Pattern(regexp = "^image/jpeg$") String contentType, @Min(1) @Max(15_728_640) long byteSize) {
}
