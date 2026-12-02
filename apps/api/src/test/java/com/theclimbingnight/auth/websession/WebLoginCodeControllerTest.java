package com.theclimbingnight.auth.websession;

import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.auth.websession.dto.WebLoginCodeResponse;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.OffsetDateTime;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(WebLoginCodeController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class WebLoginCodeControllerTest {

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	UserRepository userRepository;

	@MockitoBean
	WebLoginCodes webLoginCodes;

	private String bearer(long id, Role role) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	@Test
	void 운영진은_코드를_받는다() throws Exception {
		// given
		given(webLoginCodes.issue(1L)).willReturn(new WebLoginCodeResponse("K7Q2MX4P", OffsetDateTime.now(), 60));

		// when, then
		mockMvc.perform(post("/api/v1/web-login-codes").header("Authorization", bearer(1L, Role.ADMIN)))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.data.code").value("K7Q2MX4P"))
				.andExpect(jsonPath("$.data.expiresInSeconds").value(60));
	}

	@Test
	void 동호회원은_403이다() throws Exception {
		mockMvc.perform(post("/api/v1/web-login-codes").header("Authorization", bearer(2L, Role.MEMBER)))
				.andExpect(status().isForbidden());
		org.mockito.Mockito.verify(webLoginCodes, org.mockito.Mockito.never()).issue(anyLong());
	}

	@Test
	void 비로그인은_401이다() throws Exception {
		mockMvc.perform(post("/api/v1/web-login-codes"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
	}
}
