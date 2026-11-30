package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.AssertTrue;

public record DmRenameRequest(String title) {

	/** 이름은 없거나, 앞뒤 공백을 자른 길이가 30자 이하여야 한다. */
	@AssertTrue(message = "방 이름은 30자 이하여야 합니다.")
	public boolean isTitleValid() {
		return title == null || title.strip().length() <= 30;
	}

	/** 빈 값·공백뿐이면 null. */
	public String normalizedTitle() {
		if (title == null) {
			return null;
		}
		String stripped = title.strip();
		return stripped.isEmpty() ? null : stripped;
	}
}
