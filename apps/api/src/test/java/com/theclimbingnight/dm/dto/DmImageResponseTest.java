package com.theclimbingnight.dm.dto;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;

class DmImageResponseTest {

	@Test
	void 사진_응답을_문자열로_바꿔도_주소가_드러나지_않는다() {
		// given
		DmImageResponse image = new DmImageResponse(7L, 1080, 810, "https://r2/get/large?X-Amz-Signature=secret",
				"https://r2/get/small?X-Amz-Signature=secret", OffsetDateTime.parse("2026-12-01T03:05:00Z"));
		DmImageStatusResponse status = new DmImageStatusResponse(7L, "READY", 3L, image);

		// when
		String imageText = image.toString();
		String statusText = status.toString();

		// then
		assertThat(imageText).doesNotContain("https://", "secret").contains("mediaId=7");
		assertThat(statusText).doesNotContain("https://", "secret").contains("mediaId=7", "messageId=3");
	}
}
