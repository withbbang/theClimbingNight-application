package com.theclimbingnight.auth.web;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;

/**
 * 관리자 웹 세션 쿠키로 사용자를 확인한다. 구현은 {@code auth.websession}에 있고 서블릿 웹 컨텍스트에만 빈이 있다.
 * 빈이 없으면 {@link AuthInterceptor}는 쿠키를 보지 않는다.
 */
public interface WebSessionAuthenticator {

	/** 쿠키가 없거나 세션이 무효(없음·만료·활성 ADMIN 아님)면 빈 값. */
	Optional<AuthenticatedUser> authenticate(HttpServletRequest request);

	/** 쿠키로 인증된 요청이 쓰기 요청이면 CSRF 조건을 확인한다. 어기면 AUTH_CSRF_REJECTED. */
	void checkCsrf(HttpServletRequest request);
}
