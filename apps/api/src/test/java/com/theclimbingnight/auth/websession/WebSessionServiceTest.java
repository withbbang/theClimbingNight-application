package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.OptionalLong;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

class WebSessionServiceTest {

	private final MutableClock clock = new MutableClock(Instant.parse("2026-12-02T00:00:00Z"));
	private final WebLoginCodes codes = mock(WebLoginCodes.class);
	private final WebLoginRateLimiter limiter = mock(WebLoginRateLimiter.class);
	private final WebSessionRepository sessions = mock(WebSessionRepository.class);
	private final UserRepository users = mock(UserRepository.class);
	private final WebSessionService service = new WebSessionService(codes, limiter, sessions, users,
			new SecureRandom(), clock);

	private User user(long id, Role role) {
		User user = User.create("admin");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		return user;
	}

	@Test
	void 맞는_코드면_세션을_저장하고_원문_토큰을_돌려준다() {
		// given
		given(codes.consume("ABCD2345")).willReturn(OptionalLong.of(7L));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));

		// when
		WebSessionService.Created created = service.exchange("ABCD2345", "1.1.1.1");

		// then
		ArgumentCaptor<WebSession> saved = ArgumentCaptor.forClass(WebSession.class);
		verify(sessions).save(saved.capture());
		assertThat(created.rawToken()).matches("[A-Za-z0-9_-]{43}");
		assertThat(saved.getValue().getTokenHash()).isEqualTo(WebSessionService.hash(created.rawToken()))
				.hasSize(64).isNotEqualTo(created.rawToken());
		assertThat(saved.getValue().getUserId()).isEqualTo(7L);
		assertThat(created.user().id()).isEqualTo(7L);
	}

	@Test
	void 틀린_코드는_AUTH_WEB_CODE_INVALID다() {
		// given
		given(codes.consume("NOPE")).willReturn(OptionalLong.empty());

		// when, then
		assertThatThrownBy(() -> service.exchange("NOPE", "1.1.1.1")).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_WEB_CODE_INVALID));
		verify(sessions, never()).save(any());
	}

	@Test
	void 코드_주인이_그새_강등됐으면_AUTH_WEB_CODE_INVALID다() {
		// given
		given(codes.consume("ABCD2345")).willReturn(OptionalLong.of(7L));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

		// when, then
		assertThatThrownBy(() -> service.exchange("ABCD2345", "1.1.1.1"))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_WEB_CODE_INVALID));
		verify(sessions, never()).save(any());
	}

	@Test
	void 시도_제한이_코드_확인보다_먼저다() {
		// given
		org.mockito.Mockito.doThrow(new BusinessException(ErrorCode.AUTH_WEB_CODE_RATE_LIMITED)).when(limiter)
				.acquire("1.1.1.1");

		// when, then
		assertThatThrownBy(() -> service.exchange("ABCD2345", "1.1.1.1"))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_WEB_CODE_RATE_LIMITED));
		verify(codes, never()).consume(any());
	}

	@Test
	void 만료된_세션은_지우고_빈_값이다() {
		// given
		WebSession session = WebSession.create(7L, "h", clock.instant().minus(Duration.ofDays(8)));
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));

		// when
		Optional<AuthenticatedUser> result = service.authenticate("raw");

		// then
		assertThat(result).isEmpty();
		verify(sessions).delete(session);
	}

	@Test
	void ADMIN이_아닌_사용자의_세션은_빈_값이다() {
		// given
		WebSession session = WebSession.create(7L, "h", clock.instant());
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

		// when, then
		assertThat(service.authenticate("raw")).isEmpty();
	}

	@Test
	void 유효한_세션은_1분마다만_touch한다() {
		// given
		Instant created = clock.instant();
		WebSession session = WebSession.create(7L, "h", created);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));

		// when, then
		clock.advance(Duration.ofSeconds(30));
		assertThat(service.authenticate("raw")).contains(new AuthenticatedUser(7L, Role.ADMIN));
		assertThat(session.getLastUsedAt()).isEqualTo(created);

		clock.advance(Duration.ofSeconds(40));
		assertThat(service.authenticate("raw")).isPresent();
		assertThat(session.getLastUsedAt()).isEqualTo(clock.instant());
	}
}
