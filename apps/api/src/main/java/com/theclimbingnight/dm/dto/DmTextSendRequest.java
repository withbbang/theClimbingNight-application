package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

public record DmTextSendRequest(@NotNull @Pattern(regexp = "^[0-9a-fA-F-]{36}$") String clientMessageId,
		@NotNull String body) {

	/** 앞뒤 공백을 자른 글이 1~1000자(코드 포인트 기준)여야 한다. */
	@AssertTrue(message = "글은 1자 이상 1000자 이하여야 합니다.")
	public boolean isBodyValid() {
		if (body == null) {
			return true; // @NotNull이 잡는다.
		}
		int length = (int) body.strip().codePoints().count();
		return length >= 1 && length <= 1000;
	}

	public String normalizedBody() {
		return body.strip();
	}
}
