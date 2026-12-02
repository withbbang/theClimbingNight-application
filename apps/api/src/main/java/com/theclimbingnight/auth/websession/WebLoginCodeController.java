package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.BearerOnly;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.auth.websession.dto.WebLoginCodeResponse;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.user.entity.Role;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/web-login-codes")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class WebLoginCodeController {

	private final WebLoginCodes codes;

	public WebLoginCodeController(WebLoginCodes codes) {
		this.codes = codes;
	}

	/** 앱의 운영진이 관리자 웹 로그인용 60초 코드를 받는다. */
	@RequireRole(Role.ADMIN)
	@BearerOnly
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<WebLoginCodeResponse> issue(@CurrentUser AuthenticatedUser user) {
		return ApiResponse.success(codes.issue(user.id()));
	}
}
