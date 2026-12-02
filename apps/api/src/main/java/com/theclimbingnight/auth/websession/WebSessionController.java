package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.web.AdminWebApi;
import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.PublicApi;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.auth.websession.dto.WebSessionCreateRequest;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.user.dto.UserResponse;
import com.theclimbingnight.user.entity.Role;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/web-sessions")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class WebSessionController {

	private final WebSessionService service;
	private final WebSessionCookies cookies;
	private final AdminWebCsrfGuard csrfGuard;

	public WebSessionController(WebSessionService service, WebSessionCookies cookies, AdminWebCsrfGuard csrfGuard) {
		this.service = service;
		this.cookies = cookies;
		this.csrfGuard = csrfGuard;
	}

	/** 앱에서 받은 코드를 세션 쿠키로 바꾼다. */
	@PublicApi
	@PostMapping
	public ResponseEntity<ApiResponse<UserResponse>> create(HttpServletRequest request,
			@Valid @RequestBody WebSessionCreateRequest body) {
		csrfGuard.check(request);
		WebSessionService.Created created = service.exchange(body.code(), clientIp(request));
		return ResponseEntity.status(HttpStatus.CREATED)
				.header(HttpHeaders.SET_COOKIE, cookies.issue(created.rawToken()).toString())
				.body(ApiResponse.success(created.user()));
	}

	/** 지금 쿠키의 세션만 지운다. 쿠키가 없으면(Bearer로 부름) 쿠키만 지운다. */
	@AdminWebApi
	@RequireRole(Role.ADMIN)
	@DeleteMapping("/current")
	public ResponseEntity<Void> logout(HttpServletRequest request) {
		cookies.read(request).ifPresent(service::logout);
		return noContentClearingCookie();
	}

	/** 이 운영진의 모든 세션을 지운다. */
	@AdminWebApi
	@RequireRole(Role.ADMIN)
	@DeleteMapping
	public ResponseEntity<Void> logoutAll(@CurrentUser AuthenticatedUser user) {
		service.logoutAll(user.id());
		return noContentClearingCookie();
	}

	private ResponseEntity<Void> noContentClearingCookie() {
		return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookies.clear().toString()).build();
	}

	private static String clientIp(HttpServletRequest request) {
		String header = request.getHeader("X-Real-IP");
		return header != null && !header.isBlank() ? header.strip() : request.getRemoteAddr();
	}
}
