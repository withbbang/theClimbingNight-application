package com.theclimbingnight.dm.push;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class DmPushThrottleTest {

	private static final Instant T0 = Instant.parse("2026-12-01T00:00:00Z");

	/** 테스트가 시각을 옮길 수 있는 시계. */
	private static final class MutableClock extends Clock {
		Instant now = T0;

		@Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
		@Override public Clock withZone(java.time.ZoneId zone) { return this; }
		@Override public Instant instant() { return now; }
	}

	private final MutableClock clock = new MutableClock();
	private final DmPushThrottle throttle = new DmPushThrottle(clock);

	@Test
	void 같은_방_같은_사람은_5초_안에는_막는다() {
		assertThat(throttle.allow(1, 2)).isTrue();
		clock.now = T0.plusMillis(4900);
		assertThat(throttle.allow(1, 2)).isFalse();
		clock.now = T0.plus(Duration.ofSeconds(5));
		assertThat(throttle.allow(1, 2)).isTrue();
	}

	@Test
	void 막은_시도는_기록하지_않는다() {
		assertThat(throttle.allow(1, 2)).isTrue();
		clock.now = T0.plusSeconds(3);
		assertThat(throttle.allow(1, 2)).isFalse();
		clock.now = T0.plusSeconds(5);
		assertThat(throttle.allow(1, 2)).isTrue();
	}

	@Test
	void 다른_방이나_다른_사람은_따로_센다() {
		assertThat(throttle.allow(1, 2)).isTrue();
		assertThat(throttle.allow(3, 2)).isTrue();
		assertThat(throttle.allow(1, 4)).isTrue();
	}

	@Test
	void 항목이_1000개를_넘으면_5초_지난_것을_지운다() {
		for (int i = 0; i < 1000; i++) {
			throttle.allow(i, 1);
		}
		clock.now = T0.plusSeconds(6);
		throttle.allow(5000, 1);
		assertThat(throttle.size()).isEqualTo(1);
	}

	@Test
	void 지운_뒤에는_허용된다() {
		for (int i = 0; i < 1001; i++) {
			throttle.allow(i, 1);
		}
		clock.now = T0.plusSeconds(6);
		throttle.allow(9999, 1);
		assertThat(throttle.allow(0, 1)).isTrue();
	}
}
