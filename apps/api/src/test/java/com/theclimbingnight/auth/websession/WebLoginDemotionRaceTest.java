package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.role.RoleChangeLogRepository;
import com.theclimbingnight.user.role.RoleChangeService;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 웹 로그인 코드 교환이 사용자를 확인한 뒤 세션을 넣기 전에 멈춘 사이 강등이 들어와도, 결과적으로 강등된 사람의 세션이 남지 않는지
 * 실제 DB로 확인한다. 교환 스레드가 세 번째로 시각을 읽는 지점(시도 제한 → 코드 확인 → 세션 생성)에서 래치로 세운다.
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:web-login-demotion-race;MODE=MySQL;LOCK_TIMEOUT=10000")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class WebLoginDemotionRaceTest {

	private static final long WAIT_SECONDS = 20;
	/** 기다리는 쪽이 이 시간 안에 끝나면 잠금에 걸리지 않은 것이다. */
	private static final long BLOCKED_MILLIS = 500;
	/** 교환 스레드에서 세션을 만들 때 읽는 시각이 세 번째다. */
	private static final int PAUSE_ON_CALL = 3;

	@TestConfiguration
	static class PausingClockConfig {

		@Bean
		@Primary
		PausingClock pausingClock() {
			return new PausingClock();
		}
	}

	/** 지정한 스레드가 {@link #PAUSE_ON_CALL}번째로 시각을 읽을 때 래치로 선다. 다른 스레드는 그냥 지나간다. */
	static class PausingClock extends Clock {

		private final Clock delegate = Clock.systemUTC();
		volatile Thread pauseThread;
		private int calls;
		final CountDownLatch held = new CountDownLatch(1);
		final CountDownLatch release = new CountDownLatch(1);

		@Override
		public Instant instant() {
			if (Thread.currentThread() == pauseThread && ++calls == PAUSE_ON_CALL) {
				pauseThread = null;
				held.countDown();
				try {
					assertThat(release.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
				} catch (InterruptedException e) {
					throw new IllegalStateException(e);
				}
			}
			return delegate.instant();
		}

		@Override
		public ZoneId getZone() {
			return ZoneOffset.UTC;
		}

		@Override
		public Clock withZone(ZoneId zone) {
			throw new UnsupportedOperationException();
		}
	}

	@Autowired WebSessionService service;
	@Autowired WebLoginCodes codes;
	@Autowired WebSessionRepository sessions;
	@Autowired RoleChangeService roleChangeService;
	@Autowired RoleChangeLogRepository logs;
	@Autowired UserRepository users;
	@Autowired PausingClock clock;

	private final List<Long> created = new ArrayList<>();

	@AfterEach
	void tearDown() {
		clock.pauseThread = null;
		clock.release.countDown();
		logs.deleteAll(logs.findAll().stream().filter(l -> created.contains(l.getTargetUserId())).toList());
		sessions.deleteAll(sessions.findAll().stream().filter(s -> created.contains(s.getUserId())).toList());
		users.deleteAllById(created);
	}

	private User admin(String nickname) {
		User user = User.create(nickname);
		user.changeRole(Role.ADMIN);
		User saved = users.save(user);
		created.add(saved.getId());
		return saved;
	}

	@Test
	void 교환이_사용자를_확인한_뒤_강등되면_세션이_남지_않는다() throws Exception {
		// given: 운영진 A·B, B는 웹 로그인 코드를 받았다
		User a = admin("교환경합A");
		User b = admin("교환경합B");
		String code = codes.issue(b.getId()).code();

		// when: B의 교환이 사용자를 확인하고 세션을 넣기 전에 멈춘 사이 A가 B를 강등한다
		CompletableFuture<WebSessionService.Created> exchange = CompletableFuture.supplyAsync(() -> {
			clock.pauseThread = Thread.currentThread();
			return service.exchange(code, "10.0.0.1");
		});
		assertThat(clock.held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<?> demotion = CompletableFuture
				.supplyAsync(() -> roleChangeService.change(a.getId(), b.getId(), Role.MEMBER));
		boolean blocked = isBlocked(demotion);
		clock.release.countDown();
		exchange.get(WAIT_SECONDS, TimeUnit.SECONDS);
		demotion.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: 강등은 교환의 사용자 잠금을 기다렸고, B의 세션은 하나도 남지 않는다
		assertThat(users.findById(b.getId()).orElseThrow().getRole()).isEqualTo(Role.MEMBER);
		assertThat(sessions.findAll()).noneMatch(session -> session.getUserId() == b.getId());
		assertThat(blocked).as("강등이 교환의 사용자 잠금을 기다려야 한다").isTrue();
	}

	private static boolean isBlocked(CompletableFuture<?> waiting) throws Exception {
		try {
			waiting.get(BLOCKED_MILLIS, TimeUnit.MILLISECONDS);
			return false;
		} catch (TimeoutException expected) {
			return true;
		}
	}
}
