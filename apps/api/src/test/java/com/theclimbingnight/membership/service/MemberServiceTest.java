package com.theclimbingnight.membership.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.meetup.repository.MeetupRepository;
import com.theclimbingnight.membership.dto.MemberPeriod;
import com.theclimbingnight.membership.dto.MemberResponse;
import com.theclimbingnight.membership.dto.MemberSort;
import com.theclimbingnight.membership.repository.MemberRow;
import com.theclimbingnight.membership.repository.MemberStatsQueryRepository;
import com.theclimbingnight.penalty.service.PenaltyService;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class MemberServiceTest {

	private static final long USER_ID = 7L;
	private static final Instant NOW = Instant.parse("2026-11-15T03:00:00Z");

	@Mock
	UserRepository userRepository;

	@Mock
	MemberStatsQueryRepository memberQueryRepository;

	@Mock
	MeetupRepository meetupRepository;

	@Mock
	PenaltyService penaltyService;

	@Mock
	ApplicationEventPublisher eventPublisher;

	private MemberService service;

	@BeforeEach
	void setUp() {
		service = new MemberService(memberQueryRepository, userRepository, eventPublisher, meetupRepository,
				penaltyService, Clock.fixed(NOW, ZoneOffset.UTC));
	}

	private User user(Role role) {
		User user = User.create("회원");
		user.changeRole(role);
		ReflectionTestUtils.setField(user, "id", USER_ID);
		return user;
	}

	@Test
	void 자격을_해제하면_USER가_되고_명부_연결은_남는다() {
		// given: 서비스는 명부 저장소를 의존하지 않으므로 명부 연결은 건드릴 수 없다
		User member = user(Role.MEMBER);
		given(userRepository.findByIdForUpdate(USER_ID)).willReturn(Optional.of(member));

		// when
		service.revoke(USER_ID);

		// then
		assertThat(member.getRole()).isEqualTo(Role.USER);
		verify(userRepository).findByIdForUpdate(USER_ID);
		verify(eventPublisher).publishEvent(new MemberRevokedEvent(USER_ID));
		verifyNoMoreInteractions(userRepository, memberQueryRepository);
	}

	@Test
	void MEMBER가_아니면_404다() {
		// given
		User plain = user(Role.USER);
		User admin = user(Role.ADMIN);
		User withdrawn = user(Role.MEMBER);
		withdrawn.withdraw(Instant.parse("2026-01-01T00:00:00Z"));
		given(userRepository.findByIdForUpdate(1L)).willReturn(Optional.of(plain));
		given(userRepository.findByIdForUpdate(2L)).willReturn(Optional.of(admin));
		given(userRepository.findByIdForUpdate(3L)).willReturn(Optional.of(withdrawn));
		given(userRepository.findByIdForUpdate(4L)).willReturn(Optional.empty());

		// when & then
		for (long id : new long[] {1L, 2L, 3L, 4L}) {
			assertThatThrownBy(() -> service.revoke(id)).isInstanceOf(BusinessException.class)
					.extracting(e -> ((BusinessException) e).getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND);
		}
		assertThat(admin.getRole()).isEqualTo(Role.ADMIN);
		assertThat(plain.getRole()).isEqualTo(Role.USER);
		verifyNoInteractions(eventPublisher);
	}

	private PageResponse<MemberResponse> listWithHeld(long held, long attended) {
		Instant recentFrom = Instant.parse("2026-08-15T03:00:00Z");
		given(penaltyService.recentFrom()).willReturn(recentFrom);
		given(meetupRepository.countHeld(any(), any())).willReturn(held);
		MemberRow row = new MemberRow(1L, "닉", Role.MEMBER, 5L, "소모임", Instant.parse("2026-01-01T15:30:00Z"),
				attended, 3L, 1L);
		given(memberQueryRepository.search(eq(null), eq(null), any(), any(), eq(recentFrom), eq(MemberSort.DEFAULT),
				any())).willReturn(new PageImpl<>(List.of(row), PageRequest.of(0, 20), 1));
		return service.list(null, null, MemberPeriod.QUARTER, MemberSort.DEFAULT, 0, 20);
	}

	@Test
	void 참석률은_공통_분모로_소수_첫째_자리까지다() {
		// when
		MemberResponse response = listWithHeld(16, 13).items().get(0);

		// then
		assertThat(response.attendance().attended()).isEqualTo(13);
		assertThat(response.attendance().total()).isEqualTo(16);
		assertThat(response.attendance().rate()).isEqualByComparingTo(new BigDecimal("81.3"));
		assertThat(response.penalties().total()).isEqualTo(3);
		assertThat(response.penalties().recent()).isEqualTo(1);
		assertThat(response.joinedAt().toString()).isEqualTo("2026-01-02T00:30+09:00");
	}

	@Test
	void 열린_벙이_없으면_참석률은_null이다() {
		// when
		MemberResponse response = listWithHeld(0, 0).items().get(0);

		// then
		assertThat(response.attendance().total()).isZero();
		assertThat(response.attendance().rate()).isNull();
	}
}
