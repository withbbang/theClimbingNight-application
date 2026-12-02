package com.theclimbingnight.user.role;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.auth.websession.WebSession;
import com.theclimbingnight.auth.websession.WebSessionRepository;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 두 운영진이 서로를 동시에 강등할 때 운영진이 0명이 되지 않는지 실제 행 잠금으로 확인한다. A의 강등이 잠금을 쥔 채 래치로 서 있는
 * 동안 B의 강등이 잠금을 기다리는지 보고, A가 커밋한 뒤 B가 이미 운영진이 아니라 거절되는지 본다. 강등과 탈퇴가 겹치는 경우도 본다.
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:role-race;MODE=MySQL;LOCK_TIMEOUT=10000")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RoleChangeRaceTest {

	private static final long WAIT_SECONDS = 20;
	/** 기다리는 쪽이 이 시간 안에 끝나면 잠금에 걸리지 않은 것이다. */
	private static final long BLOCKED_MILLIS = 500;

	@Autowired RoleChangeService roleChangeService;
	@Autowired UserService userService;
	@Autowired UserRepository users;
	@Autowired RoleChangeLogRepository logs;
	@Autowired WebSessionRepository webSessions;
	@Autowired TransactionTemplate tx;
	@Autowired Clock clock;

	private final CountDownLatch held = new CountDownLatch(1);
	private final CountDownLatch release = new CountDownLatch(1);
	private final List<Long> created = new ArrayList<>();

	@AfterEach
	void tearDown() {
		release.countDown();
		logs.deleteAll();
		webSessions.deleteAll();
		users.deleteAllById(created);
	}

	private void hold() {
		held.countDown();
		try {
			assertThat(release.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		} catch (InterruptedException e) {
			throw new IllegalStateException(e);
		}
	}

	private static void assertBlocked(CompletableFuture<?> waiting) throws Exception {
		try {
			waiting.get(BLOCKED_MILLIS, TimeUnit.MILLISECONDS);
			throw new AssertionError("잠금을 기다리지 않고 끝났다");
		} catch (TimeoutException expected) {
			// 잠금에 걸렸다.
		}
	}

	private User admin(String nickname) {
		User user = User.create(nickname);
		user.changeRole(Role.ADMIN);
		User saved = users.save(user);
		created.add(saved.getId());
		return saved;
	}

	@Test
	void 서로를_동시에_강등하면_한쪽만_성공한다() throws Exception {
		// given: 운영진 A·B, B는 관리자 웹에 로그인해 있다
		User a = admin("경합운영진A");
		User b = admin("경합운영진B");
		webSessions.save(WebSession.create(b.getId(), "b".repeat(64), clock.instant()));

		// when: A가 B를 강등하고 커밋 전에 멈춘 동안 B가 A를 강등한다
		CompletableFuture<Void> first = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			roleChangeService.change(a.getId(), b.getId(), Role.MEMBER);
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<?> second = CompletableFuture
				.supplyAsync(() -> roleChangeService.change(b.getId(), a.getId(), Role.MEMBER));
		assertBlocked(second);
		release.countDown();
		first.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: B는 이미 운영진이 아니라 거절되고, 운영진은 A 한 명이다
		assertThatThrownBy(() -> second.get(WAIT_SECONDS, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
				.cause().isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_FORBIDDEN));
		assertThat(users.findById(a.getId()).orElseThrow().getRole()).isEqualTo(Role.ADMIN);
		assertThat(users.findById(b.getId()).orElseThrow().getRole()).isEqualTo(Role.MEMBER);
		assertThat(users.findAll()).filteredOn(u -> u.getRole() == Role.ADMIN && u.isActive()).hasSize(1);
		List<RoleChangeLog> written = logs.findAll();
		assertThat(written).singleElement().satisfies(log -> {
			assertThat(log.getActorUserId()).isEqualTo(a.getId());
			assertThat(log.getTargetUserId()).isEqualTo(b.getId());
			assertThat(log.getFromRole()).isEqualTo(Role.ADMIN);
			assertThat(log.getToRole()).isEqualTo(Role.MEMBER);
			assertThat(log.getCreatedAt()).isNotNull();
		});
		assertThat(webSessions.findAll()).noneMatch(session -> session.getUserId() == b.getId());
	}

	@Test
	void 강등과_탈퇴가_겹치면_운영진이_남는다() throws Exception {
		// given: 운영진 A·B·C
		User a = admin("경합운영진A");
		User b = admin("경합운영진B");
		User c = admin("경합운영진C");

		// when: A가 B를 강등하고 커밋 전에 멈춘 동안 C가 탈퇴한다
		CompletableFuture<Void> demotion = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			roleChangeService.change(a.getId(), b.getId(), Role.MEMBER);
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> withdrawal = CompletableFuture.runAsync(() -> userService.withdraw(c.getId()));
		assertBlocked(withdrawal);
		release.countDown();
		demotion.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: C는 탈퇴하고 운영진은 A 한 명이 남는다
		withdrawal.get(WAIT_SECONDS, TimeUnit.SECONDS);
		assertThat(users.findById(c.getId()).orElseThrow().isActive()).isFalse();
		assertThat(users.findAll()).filteredOn(u -> u.getRole() == Role.ADMIN && u.isActive())
				.extracting(User::getId).containsExactly(a.getId());

		// and: 마지막 운영진 A는 탈퇴할 수 없다
		assertThatThrownBy(() -> userService.withdraw(a.getId())).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.USER_WITHDRAW_LAST_ADMIN));
		assertThat(users.findById(a.getId()).orElseThrow().isActive()).isTrue();
	}

	@Test
	void A가_B를_강등하는_동안_A_본인이_탈퇴하면_기다렸다가_마지막_운영진이라_거절된다() throws Exception {
		// given: 운영진 A·B
		User a = admin("경합운영진A");
		User b = admin("경합운영진B");

		// when: A가 B를 강등하고 커밋 전에 멈춘 동안 A가 탈퇴한다
		CompletableFuture<Void> demotion = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			roleChangeService.change(a.getId(), b.getId(), Role.MEMBER);
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> withdrawal = CompletableFuture.runAsync(() -> userService.withdraw(a.getId()));
		assertBlocked(withdrawal);
		release.countDown();
		demotion.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: A는 마지막 운영진이라 탈퇴가 거절되고 운영진으로 남는다
		assertThatThrownBy(() -> withdrawal.get(WAIT_SECONDS, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
				.cause().isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.USER_WITHDRAW_LAST_ADMIN));
		User after = users.findById(a.getId()).orElseThrow();
		assertThat(after.isActive()).isTrue();
		assertThat(after.getRole()).isEqualTo(Role.ADMIN);
	}

	@Test
	void 운영진_둘이_동시에_탈퇴하면_뒤에_온_쪽은_기다렸다가_거절된다() throws Exception {
		// given: 운영진 A·B
		User a = admin("경합운영진A");
		User b = admin("경합운영진B");

		// when: A의 탈퇴가 커밋 전에 멈춘 동안 B가 탈퇴한다
		CompletableFuture<Void> first = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			userService.withdraw(a.getId());
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> second = CompletableFuture.runAsync(() -> userService.withdraw(b.getId()));
		assertBlocked(second);
		release.countDown();
		first.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: B는 마지막 운영진이라 거절되고 운영진으로 남는다
		assertThatThrownBy(() -> second.get(WAIT_SECONDS, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
				.cause().isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.USER_WITHDRAW_LAST_ADMIN));
		assertThat(users.findById(a.getId()).orElseThrow().isActive()).isFalse();
		assertThat(users.findAll()).filteredOn(u -> u.getRole() == Role.ADMIN && u.isActive())
				.extracting(User::getId).containsExactly(b.getId());
	}

	private User member(String nickname) {
		User user = User.create(nickname);
		user.changeRole(Role.MEMBER);
		User saved = users.save(user);
		created.add(saved.getId());
		return saved;
	}

	@Test
	void 동호회원_탈퇴는_운영진_행을_잠그지_않아_강등을_기다리지_않는다() throws Exception {
		// given: 운영진 A·B, 동호회원 M
		User a = admin("경합운영진A");
		User b = admin("경합운영진B");
		User m = member("경합동호회원M");

		// when: A가 B를 강등하며 운영진 행을 잠근 채 멈춘 동안 M이 탈퇴한다
		CompletableFuture<Void> demotion = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			roleChangeService.change(a.getId(), b.getId(), Role.MEMBER);
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> withdrawal = CompletableFuture.runAsync(() -> userService.withdraw(m.getId()));

		// then: M의 탈퇴는 강등이 잠금을 쥐고 있는 동안 끝난다
		withdrawal.get(WAIT_SECONDS, TimeUnit.SECONDS);
		assertThat(demotion).isNotDone();
		assertThat(users.findById(m.getId()).orElseThrow().isActive()).isFalse();
		release.countDown();
		demotion.get(WAIT_SECONDS, TimeUnit.SECONDS);
		assertThat(users.findById(b.getId()).orElseThrow().getRole()).isEqualTo(Role.MEMBER);
	}

	@Test
	void 동호회원으로_읽은_뒤_운영진이_되면서_마지막_운영진이_되면_탈퇴가_거절된다() throws Exception {
		// given: 운영진 A, 동호회원 M
		User a = admin("경합운영진A");
		User m = member("경합동호회원M");

		// when: M을 운영진으로 올리고 A를 내리는 쓰기가 두 행을 잠근 채 멈춘 동안 M이 탈퇴한다
		// (M의 탈퇴는 역할을 동호회원으로 읽고 본인 행 잠금에서 기다린다)
		CompletableFuture<Void> swap = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			for (User locked : users.findAllByIdForUpdate(List.of(a.getId(), m.getId()))) {
				locked.changeRole(locked.getId() == m.getId() ? Role.ADMIN : Role.MEMBER);
			}
			users.flush();
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> withdrawal = CompletableFuture.runAsync(() -> userService.withdraw(m.getId()));
		assertBlocked(withdrawal);
		release.countDown();
		swap.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: 잠근 행이 운영진이라 운영진 전체로 다시 세고, 마지막 운영진이라 거절된다
		assertThatThrownBy(() -> withdrawal.get(WAIT_SECONDS, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
				.cause().isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.USER_WITHDRAW_LAST_ADMIN));
		assertThat(users.findAll()).filteredOn(u -> u.getRole() == Role.ADMIN && u.isActive())
				.extracting(User::getId).containsExactly(m.getId());
	}

	@Test
	void 동호회원으로_읽은_뒤_운영진이_됐어도_다른_운영진이_있으면_탈퇴한다() throws Exception {
		// given: 운영진 A, 동호회원 M
		User a = admin("경합운영진A");
		User m = member("경합동호회원M");

		// when: M을 운영진으로 올리는 쓰기가 M 행을 잠근 채 멈춘 동안 M이 탈퇴한다
		CompletableFuture<Void> promotion = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			users.findByIdForUpdate(m.getId()).orElseThrow().changeRole(Role.ADMIN);
			users.flush();
			hold();
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		CompletableFuture<Void> withdrawal = CompletableFuture.runAsync(() -> userService.withdraw(m.getId()));
		assertBlocked(withdrawal);
		release.countDown();
		promotion.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: M은 탈퇴하고 운영진은 A가 남는다
		withdrawal.get(WAIT_SECONDS, TimeUnit.SECONDS);
		assertThat(users.findById(m.getId()).orElseThrow().isActive()).isFalse();
		assertThat(users.findAll()).filteredOn(u -> u.getRole() == Role.ADMIN && u.isActive())
				.extracting(User::getId).containsExactly(a.getId());
	}
}
