package com.theclimbingnight.auth.web;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.websession.AdminWebCsrfGuard;
import com.theclimbingnight.auth.websession.AdminWebProperties;
import com.theclimbingnight.auth.websession.CookieWebSessionAuthenticator;
import com.theclimbingnight.auth.websession.WebSessionCookies;
import com.theclimbingnight.auth.websession.WebSessionService;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@WebMvcTest(CookieProbeController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class, WebSessionCookies.class, AdminWebCsrfGuard.class,
		CookieWebSessionAuthenticator.class})
@EnableConfigurationProperties({AuthProperties.class, AdminWebProperties.class})
class AuthInterceptorCookieTest {

	private static final String HOST = "admin.example.org";
	private static final Cookie VALID = new Cookie("tcn_admin", "valid-token");
	private static final Cookie EXPIRED = new Cookie("tcn_admin", "expired-token");

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	WebSessionService webSessionService;

	@MockitoBean
	UserRepository userRepository;

	@BeforeEach
	void setUp() {
		given(webSessionService.authenticate("valid-token"))
				.willReturn(Optional.of(new AuthenticatedUser(1L, Role.ADMIN)));
		given(webSessionService.authenticate("expired-token")).willReturn(Optional.empty());
	}

	private String bearer(long id, Role role) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	private static MockHttpServletRequestBuilder fromAdminWeb(MockHttpServletRequestBuilder builder) {
		return builder.header("X-Admin-Web", "1").header("Host", HOST).header("Origin", "https://" + HOST);
	}

	@Test
	void 유효한_쿠키로_운영진_API를_부른다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/admin").cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(1))
				.andExpect(jsonPath("$.role").value("ADMIN"));
	}

	@Test
	void 무효한_쿠키로_운영진_API를_부르면_401이다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/admin").cookie(EXPIRED))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
	}

	@Test
	void 쿠키로_쓰기_요청은_CSRF를_통과해야_한다() throws Exception {
		// given, when, then
		mockMvc.perform(post("/api/cookie-probe/admin").cookie(VALID))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_CSRF_REJECTED"));
		mockMvc.perform(post("/api/cookie-probe/admin").cookie(VALID).header("X-Admin-Web", "1")
				.header("Host", HOST).header("Origin", "https://evil.example.org"))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_CSRF_REJECTED"));
		mockMvc.perform(fromAdminWeb(post("/api/cookie-probe/admin")).cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.role").value("ADMIN"));
	}

	@Test
	void 쿠키만으로는_USER_API를_부를_수_없다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/user").cookie(VALID))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		verify(webSessionService, never()).authenticate(anyString());
	}

	@Test
	void 쿠키만으로는_웹_로그인_코드를_받을_수_없다() throws Exception {
		// given, when, then
		mockMvc.perform(fromAdminWeb(post("/api/cookie-probe/bearer-only")).cookie(VALID))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		verify(webSessionService, never()).authenticate(anyString());
	}

	@Test
	void 만료된_쿠키로_공개_API를_부르면_비로그인으로_통과한다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/public-admin-web").cookie(EXPIRED))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.anonymous").value(true));
		mockMvc.perform(get("/api/cookie-probe/public").cookie(EXPIRED))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.anonymous").value(true));
	}

	@Test
	void 쿠키를_받는_공개_API는_유효한_쿠키면_사용자를_채운다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/public-admin-web").cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.anonymous").value(false))
				.andExpect(jsonPath("$.id").value(1));
		mockMvc.perform(get("/api/cookie-probe/public").cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.anonymous").value(true));
	}

	@Test
	void Bearer가_있으면_쿠키는_보지_않는다() throws Exception {
		// given
		String user = bearer(7L, Role.USER);
		String admin = bearer(8L, Role.ADMIN);

		// when, then
		mockMvc.perform(get("/api/cookie-probe/admin").header("Authorization", user).cookie(VALID))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
		mockMvc.perform(post("/api/cookie-probe/admin").header("Authorization", admin).cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(8));
		mockMvc.perform(get("/api/cookie-probe/admin").header("Authorization", "Bearer garbage").cookie(VALID))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		verify(webSessionService, never()).authenticate(anyString());
	}

	@Test
	void AdminWebApi는_역할이_USER여도_쿠키를_받는다() throws Exception {
		// given, when, then
		mockMvc.perform(get("/api/cookie-probe/admin-web").cookie(VALID))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(1))
				.andExpect(jsonPath("$.role").value("ADMIN"));
	}
}
