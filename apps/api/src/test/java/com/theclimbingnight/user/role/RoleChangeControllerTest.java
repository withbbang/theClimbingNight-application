package com.theclimbingnight.user.role;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.role.dto.RoleChangeLogResponse;
import com.theclimbingnight.user.role.dto.RoleChangeResponse;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(RoleChangeController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class RoleChangeControllerTest {

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	UserRepository userRepository;

	@MockitoBean
	RoleChangeService roleChangeService;

	private String bearer(long id, Role role) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	@Test
	void USER_역할로_바꾸려_하면_400이다() throws Exception {
		// given
		String admin = bearer(1L, Role.ADMIN);

		// when, then
		mockMvc.perform(put("/api/v1/users/2/role").header("Authorization", admin)
				.contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"USER\"}"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
		verify(roleChangeService, never()).change(anyLong(), anyLong(), any());
	}

	@Test
	void 역할이_없으면_400이다() throws Exception {
		// given
		String admin = bearer(1L, Role.ADMIN);

		// when, then
		mockMvc.perform(put("/api/v1/users/2/role").header("Authorization", admin)
				.contentType(MediaType.APPLICATION_JSON).content("{}"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
	}

	@Test
	void 운영진이_승급하면_바뀐_등급을_돌려준다() throws Exception {
		// given
		String admin = bearer(1L, Role.ADMIN);
		given(roleChangeService.change(1L, 2L, Role.ADMIN)).willReturn(new RoleChangeResponse(2L, Role.ADMIN));

		// when, then
		mockMvc.perform(put("/api/v1/users/2/role").header("Authorization", admin)
				.contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"ADMIN\"}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.data.userId").value(2))
				.andExpect(jsonPath("$.data.role").value("ADMIN"));
	}

	@Test
	void 동호회원은_403이다() throws Exception {
		// given
		String member = bearer(3L, Role.MEMBER);

		// when, then
		mockMvc.perform(put("/api/v1/users/2/role").header("Authorization", member)
				.contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"ADMIN\"}"))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
		mockMvc.perform(get("/api/v1/role-changes").header("Authorization", member))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
	}

	@Test
	void 기록은_최신순이다() throws Exception {
		// given
		String admin = bearer(1L, Role.ADMIN);
		OffsetDateTime at = OffsetDateTime.of(2026, 12, 2, 0, 0, 0, 0, ZoneOffset.UTC);
		given(roleChangeService.logs(0, 20)).willReturn(new PageResponse<>(List.of(
				new RoleChangeLogResponse(9L, 1L, "운영진", 2L, null, Role.ADMIN, Role.MEMBER, at.plusHours(1)),
				new RoleChangeLogResponse(8L, 1L, "운영진", 2L, null, Role.MEMBER, Role.ADMIN, at)), 0, 20, 2, 1));

		// when, then
		mockMvc.perform(get("/api/v1/role-changes").header("Authorization", admin))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.data.items[0].id").value(9))
				.andExpect(jsonPath("$.data.items[1].id").value(8))
				.andExpect(jsonPath("$.data.items[0].actorNickname").value("운영진"))
				.andExpect(jsonPath("$.data.items[0].targetNickname").doesNotExist())
				.andExpect(jsonPath("$.data.totalElements").value(2));
	}

	@Test
	void 기록의_size가_101이면_400이다() throws Exception {
		// given
		String admin = bearer(1L, Role.ADMIN);

		// when, then
		mockMvc.perform(get("/api/v1/role-changes?size=101").header("Authorization", admin))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
	}
}
