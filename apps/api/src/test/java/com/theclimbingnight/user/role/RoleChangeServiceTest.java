package com.theclimbingnight.user.role;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.auth.websession.WebSessionService;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.roster.entity.RosterMember;
import com.theclimbingnight.roster.entity.RosterSource;
import com.theclimbingnight.roster.repository.RosterMemberRepository;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.entity.UserStatus;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.role.dto.RoleChangeLogResponse;
import com.theclimbingnight.user.role.dto.RoleChangeResponse;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.util.ReflectionTestUtils;

class RoleChangeServiceTest {

	private final UserRepository users = mock(UserRepository.class);
	private final RosterMemberRepository roster = mock(RosterMemberRepository.class);
	private final RoleChangeLogRepository logs = mock(RoleChangeLogRepository.class);
	private final WebSessionService webSessions = mock(WebSessionService.class);
	private final RoleChangeService service = new RoleChangeService(users, roster, logs, webSessions);

	private static User user(long id, Role role) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		return user;
	}

	private void locked(long targetId, User... rows) {
		given(users.findActiveAdminsAndUserForUpdate(targetId)).willReturn(Arrays.asList(rows));
	}

	private void linked(long userId) {
		given(roster.findByUserId(userId))
				.willReturn(Optional.of(RosterMember.create("명부" + userId, null, RosterSource.IMPORT)));
	}

	private void assertError(Runnable call, ErrorCode code) {
		assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(code));
		verify(logs, never()).save(any());
	}

	@Test
	void USER는_운영진이_될_수_없다() {
		// given
		locked(2L, user(1L, Role.ADMIN), user(2L, Role.USER));

		// when, then
		assertError(() -> service.change(1L, 2L, Role.ADMIN), ErrorCode.USER_ROLE_NOT_MEMBER);
	}

	@Test
	void USER를_동호회원으로_바로_올릴_수_없다() {
		// given
		locked(2L, user(1L, Role.ADMIN), user(3L, Role.ADMIN), user(2L, Role.USER));

		// when, then
		assertError(() -> service.change(1L, 2L, Role.MEMBER), ErrorCode.USER_ROLE_NOT_MEMBER);
		verify(logs, never()).save(any());
		verify(webSessions, never()).logoutAll(anyLong());
	}

	@Test
	void USER_역할로는_바꿀_수_없다() {
		// when, then
		assertError(() -> service.change(1L, 2L, Role.USER), ErrorCode.COMMON_VALIDATION_FAILED);
		verify(users, never()).findActiveAdminsAndUserForUpdate(anyLong());
	}

	@Test
	void 그새_강등된_호출자는_403이다() {
		// given: 호출자 1은 이미 MEMBER라 잠근 목록에 없다
		locked(2L, user(2L, Role.ADMIN), user(3L, Role.ADMIN));

		// when, then
		assertError(() -> service.change(1L, 2L, Role.MEMBER), ErrorCode.AUTH_FORBIDDEN);
	}

	@Test
	void 자기_자신은_바꿀_수_없다() {
		// given
		locked(1L, user(1L, Role.ADMIN), user(2L, Role.ADMIN));

		// when, then
		assertError(() -> service.change(1L, 1L, Role.MEMBER), ErrorCode.USER_ROLE_SELF);
	}

	@Test
	void 대상이_없거나_탈퇴했으면_404다() {
		// given
		User withdrawn = user(3L, Role.MEMBER);
		ReflectionTestUtils.setField(withdrawn, "status", UserStatus.WITHDRAWN);
		locked(2L, user(1L, Role.ADMIN));
		locked(3L, user(1L, Role.ADMIN), withdrawn);

		// when, then
		assertError(() -> service.change(1L, 2L, Role.ADMIN), ErrorCode.COMMON_NOT_FOUND);
		assertError(() -> service.change(1L, 3L, Role.ADMIN), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void 이미_그_등급이면_409다() {
		// given
		locked(2L, user(1L, Role.ADMIN), user(2L, Role.ADMIN));

		// when, then
		assertError(() -> service.change(1L, 2L, Role.ADMIN), ErrorCode.USER_ROLE_UNCHANGED);
	}

	@Test
	void 명부에_없는_동호회원은_운영진이_될_수_없다() {
		// given
		locked(2L, user(1L, Role.ADMIN), user(2L, Role.MEMBER));
		given(roster.findByUserId(2L)).willReturn(Optional.empty());

		// when, then
		assertError(() -> service.change(1L, 2L, Role.ADMIN), ErrorCode.USER_ROLE_NOT_MEMBER);
	}

	@Test
	void 승급하면_기록을_남긴다() {
		// given
		User target = user(2L, Role.MEMBER);
		locked(2L, user(1L, Role.ADMIN), target);
		linked(2L);

		// when
		RoleChangeResponse response = service.change(1L, 2L, Role.ADMIN);

		// then
		assertThat(response).isEqualTo(new RoleChangeResponse(2L, Role.ADMIN));
		assertThat(target.getRole()).isEqualTo(Role.ADMIN);
		ArgumentCaptor<RoleChangeLog> saved = ArgumentCaptor.forClass(RoleChangeLog.class);
		verify(logs).save(saved.capture());
		assertThat(saved.getValue().getActorUserId()).isEqualTo(1L);
		assertThat(saved.getValue().getTargetUserId()).isEqualTo(2L);
		assertThat(saved.getValue().getFromRole()).isEqualTo(Role.MEMBER);
		assertThat(saved.getValue().getToRole()).isEqualTo(Role.ADMIN);
		verify(webSessions, never()).logoutAll(anyLong());
	}

	@Test
	void 강등하면_대상의_웹_세션을_모두_지운다() {
		// given
		User target = user(2L, Role.ADMIN);
		locked(2L, user(1L, Role.ADMIN), target);

		// when
		service.change(1L, 2L, Role.MEMBER);

		// then
		assertThat(target.getRole()).isEqualTo(Role.MEMBER);
		verify(webSessions).logoutAll(2L);
		ArgumentCaptor<RoleChangeLog> saved = ArgumentCaptor.forClass(RoleChangeLog.class);
		verify(logs).save(saved.capture());
		assertThat(saved.getValue().getFromRole()).isEqualTo(Role.ADMIN);
		assertThat(saved.getValue().getToRole()).isEqualTo(Role.MEMBER);
	}

	@Test
	void 잠금은_한_번의_정렬된_조회로_건다() {
		// given
		locked(2L, user(1L, Role.ADMIN), user(2L, Role.ADMIN));

		// when
		service.change(1L, 2L, Role.MEMBER);

		// then
		verify(users).findActiveAdminsAndUserForUpdate(2L);
		verify(users, never()).findByIdForUpdate(anyLong());
		verify(users, never()).findById(anyLong());
	}

	@Test
	void 기록은_최신순으로_읽고_탈퇴자_닉네임은_비운다() {
		// given
		User withdrawn = user(2L, Role.MEMBER);
		withdrawn.withdraw(Instant.parse("2026-12-02T01:00:00Z"));
		RoleChangeLog log = RoleChangeLog.of(1L, 2L, Role.MEMBER, Role.ADMIN);
		ReflectionTestUtils.setField(log, "id", 5L);
		ReflectionTestUtils.setField(log, "createdAt", Instant.parse("2026-12-02T00:00:00Z"));
		given(logs.findAllByOrderByIdDesc(PageRequest.of(0, 20))).willReturn(new PageImpl<>(List.of(log),
				PageRequest.of(0, 20), 1));
		given(users.findAllById(Set.of(1L, 2L))).willReturn(List.of(user(1L, Role.ADMIN), withdrawn));

		// when
		PageResponse<RoleChangeLogResponse> page = service.logs(0, 20);

		// then
		assertThat(page.items()).containsExactly(new RoleChangeLogResponse(5L, 1L, "u1", 2L, null, Role.MEMBER,
				Role.ADMIN, OffsetDateTime.of(2026, 12, 2, 0, 0, 0, 0, ZoneOffset.UTC)));
		assertThat(page.totalElements()).isEqualTo(1);
	}
}
