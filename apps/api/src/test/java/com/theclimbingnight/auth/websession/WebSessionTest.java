package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;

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
		session.touch(day29);

		// when & then
		assertThat(session.isValidAt(NOW.plus(Duration.ofDays(30)).minusSeconds(1))).isTrue();
		assertThat(session.isValidAt(NOW.plus(Duration.ofDays(30)))).isFalse();
	}

	@Test
	void 일분이_안_지났으면_touch하지_않는다() {
		// given
		WebSession session = WebSession.create(1L, "h".repeat(64), NOW);

		// when
		boolean early = session.touch(NOW.plusSeconds(60));
		boolean later = session.touch(NOW.plusSeconds(61));

		// then
		assertThat(early).isFalse();
		assertThat(later).isTrue();
		assertThat(session.getLastUsedAt()).isEqualTo(NOW.plusSeconds(61));
	}
}
