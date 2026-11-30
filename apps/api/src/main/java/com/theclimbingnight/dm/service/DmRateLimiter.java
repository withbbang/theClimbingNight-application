package com.theclimbingnight.dm.service;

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

/** 한 사용자가 10초에 30개까지 보낼 수 있다. 메모리에 두는 슬라이딩 윈도우. */
@Component
public class DmRateLimiter {

	static final int LIMIT = 30;
	static final Duration WINDOW = Duration.ofSeconds(10);
	private static final int SWEEP_THRESHOLD = 1_000;

	private final Clock clock;
	private final Map<Long, Deque<Instant>> sent = new ConcurrentHashMap<>();

	public DmRateLimiter(Clock clock) {
		this.clock = clock;
	}

	public void acquire(long userId) {
		Instant now = clock.instant();
		Instant cutoff = now.minus(WINDOW);
		if (sent.size() > SWEEP_THRESHOLD) {
			sent.values().removeIf(q -> {
				synchronized (q) {
					return q.isEmpty() || !q.peekLast().isAfter(cutoff);
				}
			});
		}
		Deque<Instant> queue = sent.computeIfAbsent(userId, id -> new ArrayDeque<>());
		synchronized (queue) {
			while (!queue.isEmpty() && !queue.peekFirst().isAfter(cutoff)) {
				queue.pollFirst();
			}
			if (queue.size() >= LIMIT) {
				throw new BusinessException(ErrorCode.DM_RATE_LIMITED);
			}
			queue.addLast(now);
		}
	}
}
