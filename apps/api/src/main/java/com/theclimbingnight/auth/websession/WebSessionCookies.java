package com.theclimbingnight.auth.websession;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.Optional;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/** 관리자 웹 세션 쿠키를 만들고 읽는다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class WebSessionCookies {

	public static final String NAME = "tcn_admin";
	private static final String PATH = "/api";

	private final AdminWebProperties properties;

	public WebSessionCookies(AdminWebProperties properties) {
		this.properties = properties;
	}

	public ResponseCookie issue(String rawToken) {
		return build(rawToken, WebSession.MAX);
	}

	public ResponseCookie clear() {
		return build("", Duration.ZERO);
	}

	public Optional<String> read(HttpServletRequest request) {
		Cookie[] cookies = request.getCookies();
		if (cookies == null) {
			return Optional.empty();
		}
		for (Cookie cookie : cookies) {
			if (NAME.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isEmpty()) {
				return Optional.of(cookie.getValue());
			}
		}
		return Optional.empty();
	}

	private ResponseCookie build(String value, Duration maxAge) {
		return ResponseCookie.from(NAME, value)
				.path(PATH)
				.httpOnly(true)
				.secure(properties.cookieSecure())
				.sameSite("Strict")
				.maxAge(maxAge)
				.build();
	}
}
