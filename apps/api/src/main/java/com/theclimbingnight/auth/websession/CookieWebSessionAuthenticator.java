package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.WebSessionAuthenticator;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;

/** {@code tcn_admin} 쿠키의 세션으로 사용자를 확인하고, 쓰기 요청의 CSRF 조건을 본다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class CookieWebSessionAuthenticator implements WebSessionAuthenticator {

	private final WebSessionCookies cookies;
	private final WebSessionService service;
	private final AdminWebCsrfGuard csrfGuard;

	public CookieWebSessionAuthenticator(WebSessionCookies cookies, WebSessionService service,
			AdminWebCsrfGuard csrfGuard) {
		this.cookies = cookies;
		this.service = service;
		this.csrfGuard = csrfGuard;
	}

	@Override
	public Optional<AuthenticatedUser> authenticate(HttpServletRequest request) {
		return cookies.read(request).flatMap(service::authenticate);
	}

	@Override
	public void checkCsrf(HttpServletRequest request) {
		if (csrfGuard.needsCheck(request.getMethod())) {
			csrfGuard.check(request);
		}
	}
}
