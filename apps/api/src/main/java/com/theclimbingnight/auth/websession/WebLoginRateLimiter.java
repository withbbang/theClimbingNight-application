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
import org.springframework.stereotype.Component;

/** 한 IP가 60초에 10번까지 코드를 교환해 볼 수 있다. 맞든 틀리든 센다. 메모리에 두는 슬라이딩 윈도우. */
@Component
public class WebLoginRateLimiter {

	static final int LIMIT = 10;
	static final Duration WINDOW = Duration.ofSeconds(60);
	private static final int SWEEP_THRESHOLD = 1_000;

	private final Clock clock;
	private final Map<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();

	public WebLoginRateLimiter(Clock clock) {
		this.clock = clock;
	}

	public void acquire(String ip) {
		Instant now = clock.instant();
		Instant cutoff = now.minus(WINDOW);
		if (attempts.size() > SWEEP_THRESHOLD) {
			attempts.values().removeIf(q -> {
				synchronized (q) {
					return q.isEmpty() || !q.peekLast().isAfter(cutoff);
				}
			});
		}
		Deque<Instant> queue = attempts.computeIfAbsent(ip, key -> new ArrayDeque<>());
		synchronized (queue) {
			while (!queue.isEmpty() && !queue.peekFirst().isAfter(cutoff)) {
				queue.pollFirst();
			}
			if (queue.size() >= LIMIT) {
				throw new BusinessException(ErrorCode.AUTH_WEB_CODE_RATE_LIMITED);
			}
			queue.addLast(now);
		}
	}
}
