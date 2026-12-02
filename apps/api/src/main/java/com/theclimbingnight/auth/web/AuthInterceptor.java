package com.theclimbingnight.auth.web;

import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class AuthInterceptor implements HandlerInterceptor {

	static final String ATTRIBUTE = AuthenticatedUser.class.getName();
	private static final String BEARER_PREFIX = "Bearer ";

	private final JwtTokenService jwtTokenService;
	private final UserRepository userRepository;
	/** 관리자 웹 쿠키 세션. 빈이 없는 컨텍스트(일부 슬라이스 테스트 등)에서는 null이고 쿠키를 보지 않는다. */
	private final WebSessionAuthenticator webSessionAuthenticator;

	public AuthInterceptor(JwtTokenService jwtTokenService, UserRepository userRepository,
			ObjectProvider<WebSessionAuthenticator> webSessionAuthenticator) {
		this.jwtTokenService = jwtTokenService;
		this.userRepository = userRepository;
		this.webSessionAuthenticator = webSessionAuthenticator.getIfAvailable();
	}

	@Override
	public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
		if (!(handler instanceof HandlerMethod handlerMethod)) {
			return true;
		}
		RequireRole requireRole = findAnnotation(handlerMethod, RequireRole.class);
		// @RequireRole은 @PublicApi보다 우선한다: 역할이 필요하면 항상 유효한 사용자를 요구한다.
		boolean anonymousAllowed = findAnnotation(handlerMethod, PublicApi.class) != null && requireRole == null;
		AuthenticatedUser user;
		if (request.getHeader(HttpHeaders.AUTHORIZATION) == null) {
			// 헤더가 없으면 관리자 웹 쿠키 세션을 본다. 쿠키가 없거나 무효면 쿠키가 없는 것처럼 처리한다:
			// 공개 API는 비로그인으로 통과(만료된 쿠키로 공개 페이지가 깨지지 않게), 그 밖은 401.
			Optional<AuthenticatedUser> cookieUser = authenticateByCookie(request, handlerMethod, requireRole);
			if (cookieUser.isEmpty()) {
				if (anonymousAllowed) {
					return true;
				}
				throw new BusinessException(ErrorCode.AUTH_REQUIRED);
			}
			user = cookieUser.get();
		} else {
			// 헤더가 있으면 Bearer로만 처리한다(쿠키·CSRF는 보지 않는다). 헤더가 유효하지 않으면(만료 포함)
			// 공개 API도 401이다. 앱이 401을 받아야 토큰을 갱신한다.
			user = authenticate(request);
		}
		if (requireRole != null && !user.role().atLeast(requireRole.value())) {
			throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
		}
		request.setAttribute(ATTRIBUTE, user);
		return true;
	}

	/** 헤더가 없거나 Bearer가 아니거나 토큰·사용자가 유효하지 않으면 AUTH_REQUIRED. 성공하면 항상 non-null. */
	private AuthenticatedUser authenticate(HttpServletRequest request) {
		String header = request.getHeader(HttpHeaders.AUTHORIZATION);
		if (header == null || !header.regionMatches(true, 0, BEARER_PREFIX, 0, BEARER_PREFIX.length())) {
			throw new BusinessException(ErrorCode.AUTH_REQUIRED);
		}
		long userId = jwtTokenService.parseAccessToken(header.substring(BEARER_PREFIX.length()).trim());
		User user = userRepository.findById(userId)
				.filter(User::isActive)
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
		return new AuthenticatedUser(user.getId(), user.getRole());
	}

	/**
	 * 쿠키를 받는 핸들러(역할이 ADMIN이거나 {@link AdminWebApi}가 있고 {@link BearerOnly}가 없음)에서만 쿠키 세션을 본다.
	 * 세션이 유효하면 쓰기 요청의 CSRF를 확인한 뒤 사용자를 돌려준다.
	 */
	private Optional<AuthenticatedUser> authenticateByCookie(HttpServletRequest request, HandlerMethod handlerMethod,
			RequireRole requireRole) {
		if (webSessionAuthenticator == null || !acceptsCookie(handlerMethod, requireRole)) {
			return Optional.empty();
		}
		Optional<AuthenticatedUser> user = webSessionAuthenticator.authenticate(request);
		if (user.isPresent()) {
			webSessionAuthenticator.checkCsrf(request);
		}
		return user;
	}

	private static boolean acceptsCookie(HandlerMethod handlerMethod, RequireRole requireRole) {
		if (findAnnotation(handlerMethod, BearerOnly.class) != null) {
			return false;
		}
		return (requireRole != null && requireRole.value() == Role.ADMIN)
				|| findAnnotation(handlerMethod, AdminWebApi.class) != null;
	}

	private static <A extends java.lang.annotation.Annotation> A findAnnotation(HandlerMethod handlerMethod,
			Class<A> type) {
		A onMethod = AnnotatedElementUtils.findMergedAnnotation(handlerMethod.getMethod(), type);
		return onMethod != null ? onMethod
				: AnnotatedElementUtils.findMergedAnnotation(handlerMethod.getBeanType(), type);
	}

}
