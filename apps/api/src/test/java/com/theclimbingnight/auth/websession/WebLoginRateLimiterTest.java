package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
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

	@Test
	void 정리가_도는_중에도_같은_IP의_한도를_넘으면_거절한다() throws Exception {
		// given: 살아 있는 IP가 정리 기준보다 많아서 매 요청마다 정리가 돈다
		for (int i = 0; i <= 1_000; i++) {
			limiter.acquire("10.0." + (i / 256) + "." + (i % 256));
		}
		int threads = 20;
		ExecutorService pool = Executors.newFixedThreadPool(threads);
		try {
			for (int round = 0; round < 200; round++) {
				String ip = "192.168.0." + round;
				CyclicBarrier start = new CyclicBarrier(threads);
				AtomicInteger accepted = new AtomicInteger();
				AtomicInteger limited = new AtomicInteger();
				List<Future<?>> futures = new ArrayList<>();
				for (int t = 0; t < threads; t++) {
					futures.add(pool.submit(() -> {
						start.await();
						try {
							limiter.acquire(ip);
							accepted.incrementAndGet();
						} catch (BusinessException e) {
							if (e.getErrorCode() == ErrorCode.AUTH_WEB_CODE_RATE_LIMITED) {
								limited.incrementAndGet();
							}
						}
						return null;
					}));
				}
				for (Future<?> f : futures) {
					f.get(10, TimeUnit.SECONDS);
				}

				// then: 한 번에 몰려도 10번만 받고 나머지는 한도로 거절한다
				assertThat(accepted.get()).as("round %d", round).isEqualTo(WebLoginRateLimiter.LIMIT);
				assertThat(limited.get()).as("round %d", round).isEqualTo(threads - WebLoginRateLimiter.LIMIT);
				assertThatThrownBy(() -> limiter.acquire(ip)).isInstanceOf(BusinessException.class);
			}
		} finally {
			pool.shutdownNow();
		}
	}
}
