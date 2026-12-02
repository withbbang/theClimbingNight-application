package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class WebSessionTest {

	private static final Instant NOW = Instant.parse("2026-01-01T00:00:00Z");

	@Test
	void 마지막_사용_7일이_지나면_무효다() {
		// given
		WebSession session = WebSession.create(1L, "h".repeat(64), NOW);

		// when & then
		Instant justBefore = NOW.plus(Duration.ofDays(7)).minus(Duration.ofMinutes(1));
		assertThat(session.isValidAt(justBefore)).isTrue();
		assertThat(session.isValidAt(NOW.plus(Duration.ofDays(7)))).isFalse();
	}

	@Test
	void 만든_지_30일이_지나면_계속_써도_무효다() {
		// given
		WebSession session = WebSession.create(1L, "h".repeat(64), NOW);
		Instant day29 = NOW.plus(Duration.ofDays(29));
		ReflectionTestUtils.setField(session, "lastUsedAt", day29);

		// when & then
		assertThat(session.isValidAt(NOW.plus(Duration.ofDays(30)).minusSeconds(1))).isTrue();
		assertThat(session.isValidAt(NOW.plus(Duration.ofDays(30)))).isFalse();
	}

	@Test
	void 일분을_넘게_지나야_갱신_대상이다() {
		// given
		WebSession session = WebSession.create(1L, "h".repeat(64), NOW);

		// when
		boolean early = session.needsTouchAt(NOW.plusSeconds(60));
		boolean later = session.needsTouchAt(NOW.plusSeconds(61));

		// then: 판정만 하고 엔티티 값은 바꾸지 않는다
		assertThat(early).isFalse();
		assertThat(later).isTrue();
		assertThat(session.getLastUsedAt()).isEqualTo(NOW);
	}
}
