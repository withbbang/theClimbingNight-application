package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
 * 한 요청이 세션 행을 읽은 뒤 멈춘 사이 다른 요청이 같은 행을 지우고 커밋해도, 앞 요청이 예외(500) 없이 끝나는지 실제 DB로 확인한다.
 * 서비스가 행을 읽은 바로 뒤 시계를 읽는 지점에서 앞 요청을 래치로 세운다.
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:web-session-race;MODE=MySQL;LOCK_TIMEOUT=10000")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class WebSessionRaceTest {

	private static final long WAIT_SECONDS = 20;

	@TestConfiguration
	static class PausingClockConfig {

		@Bean
		@Primary
		PausingClock pausingClock() {
			return new PausingClock();
		}
	}

	/** 멈추라고 지정한 스레드가 처음 시각을 읽을 때 래치로 선다. 다른 스레드는 그냥 지나간다. */
	static class PausingClock extends Clock {

		private final Clock delegate = Clock.systemUTC();
		volatile Thread pauseThread;
		volatile CountDownLatch held = new CountDownLatch(1);
		volatile CountDownLatch release = new CountDownLatch(1);

		@Override
		public Instant instant() {
			if (Thread.currentThread() == pauseThread) {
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
	@Autowired WebSessionRepository sessions;
	@Autowired UserRepository users;
	@Autowired PausingClock clock;

	private final List<Long> created = new ArrayList<>();

	@AfterEach
	void tearDown() {
		clock.pauseThread = null;
		clock.release.countDown();
		clock.held = new CountDownLatch(1);
		clock.release = new CountDownLatch(1);
		sessions.deleteAll(sessions.findAll().stream().filter(s -> created.contains(s.getUserId())).toList());
		users.deleteAllById(created);
		created.clear();
	}

	private User admin(String nickname) {
		User user = User.create(nickname);
		user.changeRole(Role.ADMIN);
		User saved = users.save(user);
		created.add(saved.getId());
		return saved;
	}

	/** 앞 요청이 행을 읽고 멈춘 사이 로그아웃이 같은 행을 지우고 커밋한 뒤, 앞 요청을 마저 진행한다. */
	private Optional<AuthenticatedUser> authenticateWhileLoggedOut(String rawToken) throws Exception {
		CompletableFuture<Optional<AuthenticatedUser>> first = CompletableFuture.supplyAsync(() -> {
			clock.pauseThread = Thread.currentThread();
			return service.authenticate(rawToken);
		});
		assertThat(clock.held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		service.logout(rawToken);
		clock.release.countDown();
		return first.get(WAIT_SECONDS, TimeUnit.SECONDS);
	}

	@Test
	void 만료_세션을_지우려는_사이_다른_요청이_먼저_지워도_예외_없이_빈_값이다() throws Exception {
		// given: 마지막 사용 8일 전인 만료 세션
		User admin = admin("세션경합만료");
		Instant past = Instant.now().minus(Duration.ofDays(8));
		sessions.save(WebSession.create(admin.getId(), WebSessionService.hash("expired-raw"), past));

		// when
		Optional<AuthenticatedUser> result = authenticateWhileLoggedOut("expired-raw");

		// then
		assertThat(result).isEmpty();
		assertThat(sessions.findByTokenHash(WebSessionService.hash("expired-raw"))).isEmpty();
	}

	@Test
	void 사용_시각을_갱신하려는_사이_다른_요청이_먼저_지워도_예외가_없다() throws Exception {
		// given: 마지막 사용 2분 전이라 갱신 대상인 유효 세션
		User admin = admin("세션경합갱신");
		Instant past = Instant.now().minus(Duration.ofMinutes(2));
		sessions.save(WebSession.create(admin.getId(), WebSessionService.hash("touch-raw"), past));

		// when: 앞 요청은 행을 지우기 전에 읽었으므로 인증은 통과할 수 있다. 예외만 없으면 된다
		authenticateWhileLoggedOut("touch-raw");

		// then: 지워진 행이 되살아나지 않는다
		assertThat(sessions.findByTokenHash(WebSessionService.hash("touch-raw"))).isEmpty();
	}
}
