package com.theclimbingnight.dm.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import com.theclimbingnight.auth.service.MutableClock;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.security.Principal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.adapter.NativeWebSocketSession;

class DmSocketRegistryTest {

	private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");

	private final MutableClock clock = new MutableClock(NOW);
	private final DmSocketRegistry registry = new DmSocketRegistry(clock);

	@Test
	void 한_사용자의_여섯_번째_연결이면_가장_오래된_연결을_4001로_닫는다() {
		// given
		List<FakeSession> sessions = new ArrayList<>();
		for (int i = 0; i < 6; i++) {
			FakeSession session = new FakeSession();
			sessions.add(session);
			// when
			registry.register(1L, session);
			clock.advance(Duration.ofMillis(1));
		}

		// then
		assertThat(sessions.get(0).closedWith).isEqualTo(new CloseStatus(4001));
		assertThat(sessions.subList(1, 6)).allSatisfy(s -> assertThat(s.closedWith).isNull());
		assertThat(registry.connectionCount(1L)).isEqualTo(5);
	}

	@Test
	void 보내기는_지정한_사용자의_모든_연결에_간다() {
		// given
		FakeSession a1 = new FakeSession();
		FakeSession a2 = new FakeSession();
		FakeSession b = new FakeSession();
		FakeSession other = new FakeSession();
		registry.register(1L, a1);
		registry.register(1L, a2);
		registry.register(2L, b);
		registry.register(3L, other);

		// when
		registry.send(List.of(1L, 2L), "{\"type\":\"x\"}");

		// then
		assertThat(List.of(a1, a2, b)).allSatisfy(s -> assertThat(s.texts()).containsExactly("{\"type\":\"x\"}"));
		assertThat(other.texts()).isEmpty();
	}

	@Test
	void 한_연결에서_보내다_예외가_나도_그_연결만_닫고_다른_연결은_받는다() {
		// given
		FakeSession broken = new FakeSession();
		broken.failOnSend = true;
		FakeSession healthy = new FakeSession();
		registry.register(1L, broken);
		registry.register(1L, healthy);

		// when
		registry.send(List.of(1L), "{\"type\":\"x\"}");

		// then
		assertThat(broken.closedWith).isNotNull();
		assertThat(healthy.closedWith).isNull();
		assertThat(healthy.texts()).containsExactly("{\"type\":\"x\"}");
		assertThat(registry.connectionCount(1L)).isEqualTo(1);
	}

	@Test
	void 정리는_1시간_넘은_연결을_4000으로_닫고_나머지에는_ping을_보낸다() {
		// given
		FakeSession old = new FakeSession();
		registry.register(1L, old);
		clock.advance(Duration.ofMillis(1));
		FakeSession exactlyHour = new FakeSession();
		registry.register(2L, exactlyHour);
		clock.advance(Duration.ofMinutes(30));
		FakeSession young = new FakeSession();
		registry.register(1L, young);
		clock.advance(Duration.ofMinutes(30));

		// when
		registry.sweep();

		// then
		assertThat(old.closedWith).isEqualTo(new CloseStatus(4000));
		assertThat(old.texts()).isEmpty();
		assertThat(young.closedWith).isNull();
		assertThat(young.texts()).containsExactly("{\"type\":\"ping\"}");
		assertThat(exactlyHour.closedWith).isNull();
		assertThat(exactlyHour.texts()).containsExactly("{\"type\":\"ping\"}");
		assertThat(registry.connectionCount(1L)).isEqualTo(1);
	}

	@Test
	void 사용자_연결을_모두_지정한_코드로_닫는다() {
		// given
		FakeSession a = new FakeSession();
		FakeSession b = new FakeSession();
		FakeSession other = new FakeSession();
		registry.register(1L, a);
		registry.register(1L, b);
		registry.register(2L, other);

		// when
		registry.closeUser(1L, new CloseStatus(4003));

		// then
		assertThat(List.of(a, b)).allSatisfy(s -> assertThat(s.closedWith).isEqualTo(new CloseStatus(4003)));
		assertThat(other.closedWith).isNull();
		assertThat(registry.connectionCount(1L)).isZero();
		assertThat(registry.connectionCount(2L)).isEqualTo(1);
	}

	@Test
	void 연결이_닫혀_빠지면_더는_보내지_않는다() {
		// given
		FakeSession session = new FakeSession();
		registry.register(1L, session);

		// when
		registry.unregister(session);
		registry.send(List.of(1L), "{\"type\":\"x\"}");

		// then
		assertThat(session.texts()).isEmpty();
		assertThat(registry.connectionCount(1L)).isZero();
	}

	@Test
	void 정리_중_Error가_나도_삼키고_다음_예약이_돈다() {
		// given
		FakeSession broken = new FakeSession();
		broken.errorOnSend = true;
		registry.register(1L, broken);

		// when / then
		// 예약 작업에서 던지면 ScheduledExecutorService가 다음 실행을 조용히 멈춘다.
		assertThatCode(registry::sweepSafely).doesNotThrowAnyException();
	}

	@Test
	void 등록할_때_Tomcat_막힌_보내기_한도를_1초로_건다() {
		// given
		Map<String, Object> properties = new HashMap<>();
		jakarta.websocket.Session nativeSession = mock(jakarta.websocket.Session.class);
		given(nativeSession.getUserProperties()).willReturn(properties);
		FakeNativeSession session = new FakeNativeSession(nativeSession);

		// when
		registry.register(1L, session);

		// then
		assertThat(properties).containsEntry(DmSocketRegistry.BLOCKING_SEND_TIMEOUT, 1000L);
	}

	static class FakeNativeSession extends FakeSession implements NativeWebSocketSession {

		private final jakarta.websocket.Session nativeSession;

		FakeNativeSession(jakarta.websocket.Session nativeSession) {
			this.nativeSession = nativeSession;
		}

		@Override
		public Object getNativeSession() {
			return nativeSession;
		}

		@Override
		public <T> T getNativeSession(Class<T> requiredType) {
			return requiredType.isInstance(nativeSession) ? requiredType.cast(nativeSession) : null;
		}
	}

	static class FakeSession implements WebSocketSession {

		final String id = UUID.randomUUID().toString();
		final Map<String, Object> attributes = new ConcurrentHashMap<>();
		final List<WebSocketMessage<?>> sent = new CopyOnWriteArrayList<>();
		volatile CloseStatus closedWith;
		volatile boolean failOnSend;
		volatile boolean errorOnSend;

		List<String> texts() {
			return sent.stream().map(m -> ((TextMessage) m).getPayload()).toList();
		}

		@Override
		public String getId() {
			return id;
		}

		@Override
		public URI getUri() {
			return null;
		}

		@Override
		public HttpHeaders getHandshakeHeaders() {
			return new HttpHeaders();
		}

		@Override
		public Map<String, Object> getAttributes() {
			return attributes;
		}

		@Override
		public Principal getPrincipal() {
			return null;
		}

		@Override
		public InetSocketAddress getLocalAddress() {
			return null;
		}

		@Override
		public InetSocketAddress getRemoteAddress() {
			return null;
		}

		@Override
		public String getAcceptedProtocol() {
			return null;
		}

		@Override
		public void setTextMessageSizeLimit(int messageSizeLimit) {
		}

		@Override
		public int getTextMessageSizeLimit() {
			return 0;
		}

		@Override
		public void setBinaryMessageSizeLimit(int messageSizeLimit) {
		}

		@Override
		public int getBinaryMessageSizeLimit() {
			return 0;
		}

		@Override
		public List<WebSocketExtension> getExtensions() {
			return List.of();
		}

		@Override
		public void sendMessage(WebSocketMessage<?> message) throws IOException {
			if (failOnSend) {
				throw new IOException("broken pipe");
			}
			if (errorOnSend) {
				throw new NoClassDefFoundError("missing");
			}
			sent.add(message);
		}

		@Override
		public boolean isOpen() {
			return closedWith == null;
		}

		@Override
		public void close() {
			close(CloseStatus.NORMAL);
		}

		@Override
		public void close(CloseStatus status) {
			if (closedWith == null) {
				closedWith = status;
			}
		}
	}
}
