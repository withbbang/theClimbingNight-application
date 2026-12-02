package com.theclimbingnight.roster.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.BDDMockito.given;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.roster.dto.RosterMemberResponse;
import com.theclimbingnight.roster.entity.RosterMember;
import com.theclimbingnight.roster.entity.RosterSource;
import com.theclimbingnight.roster.repository.RosterMemberRepository;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class RosterCommandServiceTest {

	@Mock
	RosterMemberRepository repository;

	@InjectMocks
	RosterCommandService service;

	@Test
	void 메모를_고친다() {
		// given
		RosterMember member = RosterMember.create("철수", "이전", RosterSource.IMPORT);
		ReflectionTestUtils.setField(member, "id", 1L);
		given(repository.findByIdForUpdate(1L)).willReturn(Optional.of(member));

		// when
		RosterMemberResponse response = service.updateNote(1L, "  신입 회원  ");

		// then
		assertThat(response.note()).isEqualTo("신입 회원");
		assertThat(member.getNote()).isEqualTo("신입 회원");
	}

	@Test
	void 빈_메모는_null로_저장한다() {
		// given
		RosterMember member = RosterMember.create("철수", "이전", RosterSource.IMPORT);
		ReflectionTestUtils.setField(member, "id", 1L);
		given(repository.findByIdForUpdate(1L)).willReturn(Optional.of(member));

		// when
		RosterMemberResponse response = service.updateNote(1L, "   ");

		// then
		assertThat(response.note()).isNull();
		assertThat(member.getNote()).isNull();
	}

	@Test
	void 없는_명부는_404다() {
		// given
		given(repository.findByIdForUpdate(9L)).willReturn(Optional.empty());

		// when, then
		assertThatThrownBy(() -> service.updateNote(9L, "a")).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND));
	}
}
