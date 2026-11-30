package com.theclimbingnight.user.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class UserSearchServiceTest {

	@Mock UserRepository users;
	@Mock UserAvatars avatars;
	@InjectMocks UserSearchService service;

	@Test
	void 두_글자_미만은_400이다() {
		assertThatThrownBy(() -> service.search(1L, " 가 ", 20)).isInstanceOf(BusinessException.class)
				.extracting(e -> ((BusinessException) e).getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED);
		assertThatThrownBy(() -> service.search(1L, null, 20)).isInstanceOf(BusinessException.class);
	}

	@Test
	void 와일드카드를_이스케이프해_넘긴다() {
		given(users.searchByNicknamePrefix(eq("50\\%%"), eq(1L), any(Pageable.class))).willReturn(List.of());

		assertThat(service.search(1L, " 50% ", 20)).isEmpty();
		verify(users).searchByNicknamePrefix(eq("50\\%%"), eq(1L), any(Pageable.class));
	}

	@Test
	void 역슬래시와_밑줄도_이스케이프한다() {
		given(users.searchByNicknamePrefix(eq("a\\\\\\_%"), eq(1L), any(Pageable.class))).willReturn(List.of());

		service.search(1L, "a\\_", 5);
		verify(users).searchByNicknamePrefix(eq("a\\\\\\_%"), eq(1L), any(Pageable.class));
	}

	@Test
	void 결과를_응답으로_바꾼다() {
		User user = User.create("클라");
		ReflectionTestUtils.setField(user, "id", 7L);
		given(users.searchByNicknamePrefix(eq("클라%"), eq(1L), any(Pageable.class))).willReturn(List.of(user));
		given(avatars.of(List.of(7L))).willReturn(Map.of());

		var result = service.search(1L, "클라", 20);

		assertThat(result).hasSize(1);
		assertThat(result.get(0).id()).isEqualTo(7L);
		assertThat(result.get(0).nickname()).isEqualTo("클라");
		assertThat(result.get(0).avatarUrl()).isNull();
	}
}
