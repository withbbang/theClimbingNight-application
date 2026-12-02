package com.theclimbingnight.membership.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.membership.dto.MemberPeriod;
import com.theclimbingnight.membership.dto.MemberSort;
import com.theclimbingnight.membership.service.MemberService;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(MemberController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class MemberControllerTest {

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	UserRepository userRepository;

	@MockitoBean
	MemberService memberService;

	private String adminBearer() {
		User user = User.create("admin");
		ReflectionTestUtils.setField(user, "id", 1L);
		ReflectionTestUtils.setField(user, "role", Role.ADMIN);
		given(userRepository.findById(1L)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(1L).token();
	}

	@Test
	void 모르는_정렬_값은_400이다() throws Exception {
		for (String sort : new String[] {"unknown", "nickname,up", "nickname,asc,x"}) {
			mockMvc.perform(get("/api/v1/members").param("sort", sort).header("Authorization", adminBearer()))
					.andExpect(status().isBadRequest())
					.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
		}
		verifyNoInteractions(memberService);
	}

	@Test
	void USER_역할_필터는_400이다() throws Exception {
		mockMvc.perform(get("/api/v1/members").param("role", "USER").header("Authorization", adminBearer()))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/v1/members").param("role", "NOPE").header("Authorization", adminBearer()))
				.andExpect(status().isBadRequest());
		verifyNoInteractions(memberService);
	}

	@Test
	void 기본_기간은_분기다() throws Exception {
		// given
		given(memberService.list(any(), any(), any(), any(), anyInt(), anyInt()))
				.willReturn(new PageResponse<>(List.of(), 0, 20, 0, 0));

		// when
		mockMvc.perform(get("/api/v1/members").param("sort", "penaltyRecent,desc")
				.header("Authorization", adminBearer())).andExpect(status().isOk());

		// then
		verify(memberService).list(eq(null), eq(null), eq(MemberPeriod.QUARTER),
				eq(new MemberSort(MemberSort.Field.PENALTY_RECENT, false)), eq(0), eq(20));
	}
}
