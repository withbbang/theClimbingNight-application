package com.theclimbingnight.dm.push;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 같은 방, 같은 받는 사람에게는 푸시를 5초에 한 번만 보낸다. 메모리에만 두며 재시작하면 비워진다. */
@Component
public class DmPushThrottle {

	private static final Duration INTERVAL = Duration.ofSeconds(5);
	private static final int CLEANUP_THRESHOLD = 1000;

	private record Key(long roomId, long userId) {
	}

	private final Clock clock;
	private final Map<Key, Instant> lastAllowed = new HashMap<>();

	public DmPushThrottle(Clock clock) {
		this.clock = clock;
	}

	/** 마지막 허용 뒤 5초가 지났으면 true로 기록한다. 막은 시도는 기록하지 않는다. */
	public synchronized boolean allow(long roomId, long userId) {
		Instant now = clock.instant();
		Key key = new Key(roomId, userId);
		Instant last = lastAllowed.get(key);
		if (last != null && now.isBefore(last.plus(INTERVAL))) {
			return false;
		}
		lastAllowed.put(key, now);
		if (lastAllowed.size() > CLEANUP_THRESHOLD) {
			lastAllowed.values().removeIf(at -> !now.isBefore(at.plus(INTERVAL)));
		}
		return true;
	}

	synchronized int size() {
		return lastAllowed.size();
	}
}
