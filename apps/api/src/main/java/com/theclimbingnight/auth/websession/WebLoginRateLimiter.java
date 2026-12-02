package com.theclimbingnight.auth.websession;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;

/** 한 IP가 60초에 10번까지 코드를 교환해 볼 수 있다. 맞든 틀리든 센다. 메모리에 두는 슬라이딩 윈도우. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class WebLoginRateLimiter {

	static final int LIMIT = 10;
	static final Duration WINDOW = Duration.ofSeconds(60);
	private static final int SWEEP_THRESHOLD = 1_000;

	private final Clock clock;
	private final Map<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();

	public WebLoginRateLimiter(Clock clock) {
		this.clock = clock;
	}

	/**
	 * 키별 기록은 {@code ConcurrentHashMap}의 compute 계열 안에서만 읽고 바꾼다. 정리가 지운 기록에 다른 요청이 몰래 쓰는 경쟁이
	 * 없다(정리도 키별로 잠그고, 비었을 때만 지운다).
	 */
	public void acquire(String ip) {
		Instant now = clock.instant();
		Instant cutoff = now.minus(WINDOW);
		if (attempts.size() > SWEEP_THRESHOLD) {
			for (String key : attempts.keySet()) {
				attempts.computeIfPresent(key, (k, queue) -> {
					dropExpired(queue, cutoff);
					return queue.isEmpty() ? null : queue;
				});
			}
		}
		attempts.compute(ip, (key, existing) -> {
			Deque<Instant> queue = existing == null ? new ArrayDeque<>() : existing;
			dropExpired(queue, cutoff);
			if (queue.size() >= LIMIT) {
				// 예외는 compute 밖으로 나가고 매핑은 그대로 남는다(지난 기록만 정리된 채).
				throw new BusinessException(ErrorCode.AUTH_WEB_CODE_RATE_LIMITED);
			}
			queue.addLast(now);
			return queue;
		});
	}

	private static void dropExpired(Deque<Instant> queue, Instant cutoff) {
		while (!queue.isEmpty() && !queue.peekFirst().isAfter(cutoff)) {
			queue.pollFirst();
		}
	}
}
