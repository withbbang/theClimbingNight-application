package com.theclimbingnight.feed.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record PostCreateRequest(@NotNull @Size(min = 1, max = 10) List<@Valid PostMediaSpec> media) {

	public static final int MAX_VIDEOS = 3;

	public long videoCount() {
		return media == null ? 0 : media.stream().filter(m -> m != null && m.isVideo()).count();
	}

	@AssertTrue(message = "영상은 3개까지 올릴 수 있습니다.")
	public boolean isWithinVideoLimit() {
		return videoCount() <= MAX_VIDEOS;
	}
}
