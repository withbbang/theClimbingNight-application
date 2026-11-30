package com.theclimbingnight.dm.controller;

import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.dm.service.DmMessageCommandService;
import com.theclimbingnight.dm.service.DmMessageQueryService;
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

@WebMvcTest(DmMessageController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class DmMessageControllerTest {

	@Autowired MockMvc mockMvc;
	@Autowired JwtTokenService jwtTokenService;

	@MockitoBean UserRepository userRepository;
	@MockitoBean DmMessageCommandService commandService;
	@MockitoBean DmMessageQueryService queryService;

	private String bearer(long id) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", Role.USER);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	@Test
	void list_ok_with_default_size() throws Exception {
		String bearer = bearer(1L);
		given(queryService.list(1L, 7L, null, null, 20)).willReturn(new CursorResponse<>(List.of(), null));

		mockMvc.perform(get("/api/v1/dm/rooms/7/messages").header("Authorization", bearer))
				.andExpect(status().isOk()).andExpect(jsonPath("$.data.items").isEmpty());
	}

	@Test
	void cursor_and_after_together_400() throws Exception {
		mockMvc.perform(get("/api/v1/dm/rooms/7/messages?cursor=abc&after=3").header("Authorization", bearer(1L)))
				.andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
	}

	@Test
	void size_over_50_400() throws Exception {
		mockMvc.perform(get("/api/v1/dm/rooms/7/messages?size=51").header("Authorization", bearer(1L)))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/v1/dm/rooms/7/messages?size=0").header("Authorization", bearer(1L)))
				.andExpect(status().isBadRequest());
	}

	@Test
	void anonymous_401() throws Exception {
		mockMvc.perform(get("/api/v1/dm/rooms/7/messages")).andExpect(status().isUnauthorized());
	}
}
