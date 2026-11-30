package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class DmRateLimiterTest {

	private static final Instant START = Instant.parse("2026-11-30T12:00:00Z");

	private static class MutableClock extends Clock {
		Instant now = START;

		@Override
		public ZoneId getZone() {
			return ZoneOffset.UTC;
		}

		@Override
		public Clock withZone(ZoneId zone) {
			return this;
		}

		@Override
		public Instant instant() {
			return now;
		}
	}

	@Test
	void thirty_pass_and_thirty_first_is_limited() {
		MutableClock clock = new MutableClock();
		DmRateLimiter limiter = new DmRateLimiter(clock);
		for (int i = 0; i < 30; i++) {
			limiter.acquire(1L);
		}
		assertThatThrownBy(() -> limiter.acquire(1L)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_RATE_LIMITED));
	}

	@Test
	void other_user_is_independent() {
		DmRateLimiter limiter = new DmRateLimiter(new MutableClock());
		for (int i = 0; i < 30; i++) {
			limiter.acquire(1L);
		}
		limiter.acquire(2L);
	}

	@Test
	void passes_again_after_ten_seconds() {
		MutableClock clock = new MutableClock();
		DmRateLimiter limiter = new DmRateLimiter(clock);
		for (int i = 0; i < 30; i++) {
			limiter.acquire(1L);
		}
		clock.now = START.plus(Duration.ofSeconds(10)).plusMillis(1);
		limiter.acquire(1L);
	}
}
