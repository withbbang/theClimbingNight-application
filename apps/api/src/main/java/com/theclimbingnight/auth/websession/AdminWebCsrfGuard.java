package com.theclimbingnight.auth.websession;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Set;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;

/** 쿠키로 인증하는 쓰기 요청이 우리 관리자 웹 화면에서 온 것인지 확인한다. X-Forwarded-Host는 보지 않는다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class AdminWebCsrfGuard {

	public static final String HEADER = "X-Admin-Web";
	private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

	private final AdminWebProperties properties;

	public AdminWebCsrfGuard(AdminWebProperties properties) {
		this.properties = properties;
	}

	public boolean needsCheck(String method) {
		return method == null || !SAFE_METHODS.contains(method.toUpperCase(java.util.Locale.ROOT));
	}

	public void check(HttpServletRequest request) {
		if (!"1".equals(request.getHeader(HEADER))) {
			throw new BusinessException(ErrorCode.AUTH_CSRF_REJECTED);
		}
		String origin = request.getHeader(HttpHeaders.ORIGIN);
		String host = request.getHeader(HttpHeaders.HOST);
		boolean sameHost = origin != null && host != null && origin.equals("https://" + host);
		if (!sameHost && (origin == null || !properties.extraAllowedOrigins().contains(origin))) {
			throw new BusinessException(ErrorCode.AUTH_CSRF_REJECTED);
		}
	}
}
