package com.theclimbingnight.auth.web;

import com.theclimbingnight.user.entity.Role;
import java.util.HashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** 쿠키 세션이 통하는 범위를 확인하는 시험용 컨트롤러. */
@RestController
class CookieProbeController {

	@RequireRole(Role.ADMIN)
	@GetMapping("/api/cookie-probe/admin")
	Map<String, Object> adminRead(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@RequireRole(Role.ADMIN)
	@PostMapping("/api/cookie-probe/admin")
	Map<String, Object> adminWrite(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@GetMapping("/api/cookie-probe/user")
	Map<String, Object> user(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@RequireRole(Role.ADMIN)
	@BearerOnly
	@PostMapping("/api/cookie-probe/bearer-only")
	Map<String, Object> bearerOnly(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@PublicApi
	@GetMapping("/api/cookie-probe/public")
	Map<String, Object> publicApi(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@PublicApi
	@AdminWebApi
	@GetMapping("/api/cookie-probe/public-admin-web")
	Map<String, Object> publicAdminWeb(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	@AdminWebApi
	@GetMapping("/api/cookie-probe/admin-web")
	Map<String, Object> adminWeb(@CurrentUser AuthenticatedUser user) {
		return describe(user);
	}

	private static Map<String, Object> describe(AuthenticatedUser user) {
		Map<String, Object> body = new HashMap<>();
		body.put("id", user == null ? null : user.id());
		body.put("role", user == null ? null : user.role().name());
		body.put("anonymous", user == null);
		return body;
	}
}
