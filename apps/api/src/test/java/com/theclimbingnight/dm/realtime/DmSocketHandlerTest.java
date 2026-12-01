package com.theclimbingnight.dm.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.dm.realtime.DmSocketRegistryTest.FakeSession;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;

class DmSocketHandlerTest {

	private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");
	private static final long USER_ID = 1L;

	private final DmSocketRegistry registry = new DmSocketRegistry(new MutableClock(NOW));
	private final UserRepository userRepository = mock(UserRepository.class);
	private final DmSocketHandler handler = new DmSocketHandler(registry, userRepository);

	private FakeSession handshaken() {
		FakeSession session = new FakeSession();
		session.attributes.put(DmSocketHandshakeInterceptor.USER_ID, USER_ID);
		return session;
	}

	@Test
	void 핸드셰이크와_등록_사이에_탈퇴했으면_등록을_빼고_4003으로_닫는다() throws Exception {
		// given
		// 핸드셰이크 검사는 통과했지만 등록 전에 탈퇴가 커밋되고 closeUser가 먼저 지나갔다.
		User withdrawn = User.create("별이");
		withdrawn.withdraw(NOW);
		given(userRepository.findById(USER_ID)).willReturn(Optional.of(withdrawn));
		FakeSession session = handshaken();

		// when
		handler.afterConnectionEstablished(session);

		// then
		assertThat(session.closedWith).isEqualTo(new CloseStatus(4003));
		assertThat(registry.connectionCount(USER_ID)).isZero();
	}

	@Test
	void 등록_뒤에도_활성_사용자면_연결을_유지한다() throws Exception {
		// given
		given(userRepository.findById(USER_ID)).willReturn(Optional.of(User.create("별이")));
		FakeSession session = handshaken();

		// when
		handler.afterConnectionEstablished(session);

		// then
		assertThat(session.closedWith).isNull();
		assertThat(registry.connectionCount(USER_ID)).isEqualTo(1);
	}
}
