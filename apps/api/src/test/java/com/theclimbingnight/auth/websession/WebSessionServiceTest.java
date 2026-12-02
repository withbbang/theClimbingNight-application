package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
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
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

class WebSessionServiceTest {

	private static final WebLoginCodes.Consumed CONSUMED = new WebLoginCodes.Consumed("ABCD2345", 7L,
			Instant.parse("2026-12-02T00:01:00Z"));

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
		given(codes.consume("ABCD2345")).willReturn(Optional.of(CONSUMED));
		given(users.findByIdForUpdate(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));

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
		given(codes.consume("NOPE")).willReturn(Optional.empty());

		// when, then
		assertThatThrownBy(() -> service.exchange("NOPE", "1.1.1.1")).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_WEB_CODE_INVALID));
		verify(sessions, never()).save(any());
	}

	@Test
	void 코드_주인이_그새_강등됐으면_AUTH_WEB_CODE_INVALID다() {
		// given
		given(codes.consume("ABCD2345")).willReturn(Optional.of(CONSUMED));
		given(users.findByIdForUpdate(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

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
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));

		// when
		Optional<AuthenticatedUser> result = service.authenticate("raw");

		// then
		assertThat(result).isEmpty();
		verify(sessions).deleteByIdIfExists(3L);
	}

	@Test
	void ADMIN이_아닌_사용자의_세션은_빈_값이다() {
		// given
		WebSession session = WebSession.create(7L, "h", clock.instant());
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

		// when, then
		assertThat(service.authenticate("raw")).isEmpty();
	}

	@Test
	void ADMIN이_아닌_사용자의_세션은_지운다() {
		// given: 다시 운영진이 돼도 이 세션이 되살아나면 안 된다
		WebSession session = WebSession.create(7L, "h", clock.instant());
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

		// when
		service.authenticate("raw");

		// then
		verify(sessions).deleteByIdIfExists(3L);
	}

	@Test
	void 사용자가_없으면_세션을_지운다() {
		// given
		WebSession session = WebSession.create(7L, "h", clock.instant());
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.empty());

		// when
		Optional<AuthenticatedUser> result = service.authenticate("raw");

		// then
		assertThat(result).isEmpty();
		verify(sessions).deleteByIdIfExists(3L);
	}

	@Test
	void 교환은_사용자_행을_잠그고_확인한다() {
		// given
		given(codes.consume("ABCD2345")).willReturn(Optional.of(CONSUMED));
		given(users.findByIdForUpdate(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));

		// when
		service.exchange("ABCD2345", "1.1.1.1");

		// then
		verify(users).findByIdForUpdate(7L);
		verify(users, never()).findById(anyLong());
	}

	@Test
	void 마지막_사용에서_1분_안이면_사용_시각을_갱신하지_않는다() {
		// given
		WebSession session = WebSession.create(7L, "h", clock.instant());
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));
		clock.advance(Duration.ofSeconds(60));

		// when, then
		assertThat(service.authenticate("raw")).contains(new AuthenticatedUser(7L, Role.ADMIN));
		verify(sessions, never()).touch(anyLong(), any(), any());
	}

	@Test
	void 마지막_사용에서_1분이_넘었으면_조건부_쿼리로_갱신한다() {
		// given
		Instant created = clock.instant();
		WebSession session = WebSession.create(7L, "h", created);
		ReflectionTestUtils.setField(session, "id", 3L);
		given(sessions.findByTokenHash(WebSessionService.hash("raw"))).willReturn(Optional.of(session));
		given(users.findById(7L)).willReturn(Optional.of(user(7L, Role.ADMIN)));
		clock.advance(Duration.ofSeconds(61));

		// when
		Optional<AuthenticatedUser> result = service.authenticate("raw");

		// then: 엔티티는 바꾸지 않고 기준 시각(지금 - 1분)을 붙여 갱신한다
		assertThat(result).contains(new AuthenticatedUser(7L, Role.ADMIN));
		verify(sessions).touch(3L, clock.instant(), clock.instant().minus(WebSession.TOUCH_INTERVAL));
		assertThat(session.getLastUsedAt()).isEqualTo(created);
	}

	@Test
	void 로그아웃은_토큰_해시로_바로_지운다() {
		// when
		service.logout("raw");

		// then
		verify(sessions).deleteByTokenHashIfExists(WebSessionService.hash("raw"));
		verify(sessions, never()).findByTokenHash(any());
	}

	/** 실제 자원 없이 트랜잭션 동기화(커밋·롤백 뒤 콜백)만 돌리는 트랜잭션 관리자. */
	private static final class SyncOnlyTransactionManager extends AbstractPlatformTransactionManager {

		@Override
		protected Object doGetTransaction() {
			return new Object();
		}

		@Override
		protected void doBegin(Object transaction, TransactionDefinition definition) {
		}

		@Override
		protected void doCommit(DefaultTransactionStatus status) {
		}

		@Override
		protected void doRollback(DefaultTransactionStatus status) {
		}
	}

	@Test
	void 사용자_잠금에서_실패해_롤백되면_같은_코드로_다시_교환할_수_있다() {
		// given: 진짜 코드 저장소, 첫 사용자 잠금은 대기 시간 초과로 실패한다
		WebLoginCodes realCodes = new WebLoginCodes(clock, new SecureRandom());
		WebSessionService real = new WebSessionService(realCodes, limiter, sessions, users, new SecureRandom(), clock);
		TransactionTemplate tx = new TransactionTemplate(new SyncOnlyTransactionManager());
		String code = realCodes.issue(7L).code();
		given(users.findByIdForUpdate(7L)).willThrow(new PessimisticLockingFailureException("lock wait timeout"))
				.willReturn(Optional.of(user(7L, Role.ADMIN)));

		// when
		assertThatThrownBy(() -> tx.execute(status -> real.exchange(code, "1.1.1.1")))
				.isInstanceOf(PessimisticLockingFailureException.class);
		WebSessionService.Created created = tx.execute(status -> real.exchange(code, "1.1.1.1"));

		// then
		assertThat(created.user().id()).isEqualTo(7L);
		assertThat(realCodes.size()).isZero();
	}

	@Test
	void 코드_주인이_운영진이_아니어서_거절되면_코드를_되살리지_않는다() {
		// given
		WebLoginCodes realCodes = new WebLoginCodes(clock, new SecureRandom());
		WebSessionService real = new WebSessionService(realCodes, limiter, sessions, users, new SecureRandom(), clock);
		TransactionTemplate tx = new TransactionTemplate(new SyncOnlyTransactionManager());
		String code = realCodes.issue(7L).code();
		given(users.findByIdForUpdate(7L)).willReturn(Optional.of(user(7L, Role.MEMBER)));

		// when
		assertThatThrownBy(() -> tx.execute(status -> real.exchange(code, "1.1.1.1")))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_WEB_CODE_INVALID));

		// then
		assertThat(realCodes.size()).isZero();
	}
}
