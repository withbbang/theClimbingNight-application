package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.common.FailureSummary;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.adapter.NativeWebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator.OverflowStrategy;

/**
 * 사용자 → 열린 DM 연결 목록(서버 한 대 메모리). 보내기는 연결마다 버퍼 10초·512KB를 넘으면 그 연결만 닫는다.
 * 25초마다 글 이벤트 {@code {"type":"ping"}}을 보내고 1시간 넘은 연결은 4000으로 닫는다. 이 정리용 실행기는
 * 빈으로 등록하지 않는다: TaskScheduler·ScheduledExecutorService 빈이 생기면 Boot의 taskScheduler 자동 설정이
 * 물러나 모든 @Scheduled 작업이 그쪽으로 옮겨 간다.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketRegistry {

	static final int MAX_PER_USER = 5;
	static final Duration MAX_AGE = Duration.ofHours(1);
	static final Duration SWEEP_INTERVAL = Duration.ofSeconds(25);
	static final CloseStatus EXPIRED = new CloseStatus(4000);
	static final CloseStatus TOO_MANY = new CloseStatus(4001);
	static final String PING = "{\"type\":\"ping\"}";
	private static final int SEND_TIME_LIMIT_MILLIS = 10_000;
	private static final int BUFFER_SIZE_LIMIT = 512 * 1024;
	/** Tomcat {@code Constants.BLOCKING_SEND_TIMEOUT_PROPERTY}. 값은 Long이어야 읽힌다(기본 20초). */
	static final String BLOCKING_SEND_TIMEOUT = "org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT";
	/**
	 * 보내기는 이벤트 실행기 스레드 하나가 연결마다 차례로 한다. 받는 쪽이 막힌 연결 하나가 이만큼 그 뒤 연결의 전송을 늦춘다.
	 * 버퍼가 1초 넘게 비지 않는 연결은 어차피 믿을 수 없어 4500으로 닫고, 앱은 다시 연결해 REST로 빈 곳을 채운다.
	 */
	private static final long BLOCKING_SEND_TIMEOUT_MILLIS = 1000L;

	private static final Logger log = LoggerFactory.getLogger(DmSocketRegistry.class);

	private record Connection(long userId, WebSocketSession session, Instant openedAt) {
	}

	private final Clock clock;
	private final Object lock = new Object();
	private final Map<Long, Deque<Connection>> byUser = new HashMap<>();
	private final Map<String, Connection> bySession = new HashMap<>();
	private ScheduledExecutorService sweeper;

	public DmSocketRegistry(Clock clock) {
		this.clock = clock;
	}

	@PostConstruct
	void start() {
		sweeper = Executors.newSingleThreadScheduledExecutor(runnable -> {
			Thread thread = new Thread(runnable, "dm-socket-sweep");
			thread.setDaemon(true);
			return thread;
		});
		long period = SWEEP_INTERVAL.toMillis();
		sweeper.scheduleWithFixedDelay(this::sweepSafely, period, period, TimeUnit.MILLISECONDS);
	}

	@PreDestroy
	void stop() {
		if (sweeper != null) {
			sweeper.shutdownNow();
		}
	}

	public void register(long userId, WebSocketSession raw) {
		limitBlockingSend(raw);
		Connection added = new Connection(userId,
				new ConcurrentWebSocketSessionDecorator(raw, SEND_TIME_LIMIT_MILLIS, BUFFER_SIZE_LIMIT,
						OverflowStrategy.TERMINATE),
				clock.instant());
		List<Connection> evicted = new ArrayList<>();
		synchronized (lock) {
			Deque<Connection> list = byUser.computeIfAbsent(userId, k -> new ArrayDeque<>());
			list.addLast(added);
			bySession.put(raw.getId(), added);
			while (list.size() > MAX_PER_USER) {
				Connection oldest = list.removeFirst();
				bySession.remove(oldest.session().getId());
				evicted.add(oldest);
			}
		}
		evicted.forEach(c -> closeQuietly(c, TOO_MANY));
	}

	public void unregister(WebSocketSession session) {
		synchronized (lock) {
			Connection removed = bySession.remove(session.getId());
			if (removed != null) {
				removeFromUser(removed);
			}
		}
	}

	/** 보내다 예외가 나면 그 연결만 닫고 다음 연결로 넘어간다. */
	public void send(Collection<Long> userIds, String json) {
		List<Connection> targets = new ArrayList<>();
		synchronized (lock) {
			for (Long userId : userIds) {
				Deque<Connection> list = byUser.get(userId);
				if (list != null) {
					targets.addAll(list);
				}
			}
		}
		TextMessage message = new TextMessage(json);
		targets.forEach(c -> sendTo(c, message));
	}

	public void closeUser(long userId, CloseStatus status) {
		List<Connection> closing;
		synchronized (lock) {
			Deque<Connection> list = byUser.remove(userId);
			if (list == null) {
				return;
			}
			closing = new ArrayList<>(list);
			closing.forEach(c -> bySession.remove(c.session().getId()));
		}
		closing.forEach(c -> closeQuietly(c, status));
	}

	/** 연결된 지 1시간 넘은 것은 4000으로 닫고, 나머지에는 ping을 보낸다. */
	public void sweep() {
		Instant cutoff = clock.instant().minus(MAX_AGE);
		List<Connection> expired = new ArrayList<>();
		List<Connection> alive = new ArrayList<>();
		synchronized (lock) {
			for (Connection c : bySession.values()) {
				(c.openedAt().isBefore(cutoff) ? expired : alive).add(c);
			}
			expired.forEach(c -> {
				bySession.remove(c.session().getId());
				removeFromUser(c);
			});
		}
		expired.forEach(c -> closeQuietly(c, EXPIRED));
		TextMessage ping = new TextMessage(PING);
		alive.forEach(c -> sendTo(c, ping));
	}

	public int connectionCount(long userId) {
		synchronized (lock) {
			Deque<Connection> list = byUser.get(userId);
			return list == null ? 0 : list.size();
		}
	}

	void sweepSafely() {
		try {
			sweep();
		} catch (RuntimeException | Error e) {
			// 예외가 새면 예약이 조용히 멈춘다. Error도 잡는다(메모리 부족은 ExitOnOutOfMemoryError로 프로세스가 끝난다).
			log.error("DM 연결 정리 실패 type={}", FailureSummary.of(e));
		}
	}

	private void sendTo(Connection c, TextMessage message) {
		try {
			c.session().sendMessage(message);
		} catch (Exception e) {
			log.warn("DM 연결 보내기 실패, 연결을 닫음 type={}", FailureSummary.of(e));
			unregister(c.session());
			closeQuietly(c, CloseStatus.SESSION_NOT_RELIABLE);
		}
	}

	private void removeFromUser(Connection c) {
		Deque<Connection> list = byUser.get(c.userId());
		if (list != null) {
			list.remove(c);
			if (list.isEmpty()) {
				byUser.remove(c.userId());
			}
		}
	}

	private static void closeQuietly(Connection c, CloseStatus status) {
		try {
			c.session().close(status);
		} catch (Exception e) {
			log.debug("DM 연결 닫기 실패 type={}", FailureSummary.of(e));
		}
	}

	private static void limitBlockingSend(WebSocketSession raw) {
		if (raw instanceof NativeWebSocketSession nativeSession) {
			jakarta.websocket.Session session = nativeSession.getNativeSession(jakarta.websocket.Session.class);
			if (session != null) {
				session.getUserProperties().put(BLOCKING_SEND_TIMEOUT, BLOCKING_SEND_TIMEOUT_MILLIS);
			}
		}
	}
}
