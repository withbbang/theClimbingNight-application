package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class WebLoginRateLimiterTest {

	private final MutableClock clock = new MutableClock(Instant.parse("2026-12-02T00:00:00Z"));
	private final WebLoginRateLimiter limiter = new WebLoginRateLimiter(clock);

	@Test
	void 같은_IP는_60초에_10번까지다() {
		// given
		for (int i = 0; i < 10; i++) {
			limiter.acquire("1.1.1.1");
		}

		// when, then
		assertThatThrownBy(() -> limiter.acquire("1.1.1.1"))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> org.assertj.core.api.Assertions.assertThat(e.getErrorCode())
								.isEqualTo(ErrorCode.AUTH_WEB_CODE_RATE_LIMITED));
	}

	@Test
	void 육십초가_지나면_다시_받는다() {
		// given
		for (int i = 0; i < 10; i++) {
			limiter.acquire("1.1.1.1");
		}

		// when
		clock.advance(Duration.ofSeconds(60));

		// then
		assertThatCode(() -> limiter.acquire("1.1.1.1")).doesNotThrowAnyException();
	}

	@Test
	void IP가_다르면_따로_센다() {
		// given
		for (int i = 0; i < 10; i++) {
			limiter.acquire("1.1.1.1");
		}

		// when, then
		assertThatCode(() -> limiter.acquire("2.2.2.2")).doesNotThrowAnyException();
	}
}
