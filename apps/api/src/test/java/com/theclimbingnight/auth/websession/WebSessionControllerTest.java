package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.user.dto.UserResponse;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@WebMvcTest(value = WebSessionController.class, properties = "app.admin-web.cookie-secure=true")
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class, WebSessionCookies.class, AdminWebCsrfGuard.class})
@EnableConfigurationProperties({AuthProperties.class, AdminWebProperties.class})
class WebSessionControllerTest {

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	WebSessionService service;

	@MockitoBean
	UserRepository userRepository;

	private MockHttpServletRequestBuilder exchange() {
		return post("/api/v1/web-sessions").contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"ABCD2345\"}")
				.header("Host", "wildbychoice.dpdns.org").header("Origin", "https://wildbychoice.dpdns.org");
	}

	private String adminBearer() {
		User admin = User.create("admin");
		ReflectionTestUtils.setField(admin, "id", 7L);
		ReflectionTestUtils.setField(admin, "role", Role.ADMIN);
		given(userRepository.findById(7L)).willReturn(Optional.of(admin));
		return "Bearer " + jwtTokenService.issueAccessToken(7L).token();
	}

	@Test
	void 코드_교환은_201과_쿠키를_준다() throws Exception {
		// given
		given(service.exchange("ABCD2345", "9.9.9.9"))
				.willReturn(new WebSessionService.Created("raw-token", new UserResponse(7L, "admin", Role.ADMIN)));

		// when, then
		String cookie = mockMvc.perform(exchange().header("X-Admin-Web", "1").header("X-Real-IP", "9.9.9.9"))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.data.id").value(7))
				.andReturn().getResponse().getHeader("Set-Cookie");
		assertThat(cookie).startsWith("tcn_admin=raw-token").contains("Path=/api", "HttpOnly", "SameSite=Strict",
				"Secure", "Max-Age=2592000");
	}

	@Test
	void 코드_교환도_CSRF_조건을_본다() throws Exception {
		mockMvc.perform(exchange())
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_CSRF_REJECTED"));
	}

	@Test
	void 로그아웃은_쿠키를_지운다() throws Exception {
		String cookie = mockMvc.perform(delete("/api/v1/web-sessions/current").header("Authorization", adminBearer()))
				.andExpect(status().isNoContent())
				.andReturn().getResponse().getHeader("Set-Cookie");
		assertThat(cookie).startsWith("tcn_admin=;").contains("Max-Age=0", "Path=/api", "HttpOnly");
	}

	@Test
	void 전체_로그아웃은_호출자의_세션을_모두_지우고_쿠키도_지운다() throws Exception {
		String cookie = mockMvc.perform(delete("/api/v1/web-sessions").header("Authorization", adminBearer()))
				.andExpect(status().isNoContent())
				.andReturn().getResponse().getHeader("Set-Cookie");
		assertThat(cookie).contains("Max-Age=0");
		org.mockito.Mockito.verify(service).logoutAll(7L);
	}
}
