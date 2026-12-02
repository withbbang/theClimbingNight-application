package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.web.PublicApi;
import com.theclimbingnight.auth.websession.dto.WebLoginCodeResponse;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.repository.UserRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 로컬 개발용: 앱 없이 지정한 운영진의 웹 로그인 코드를 받는다. local 프로필이면서 {@code app.admin-web.dev-login-enabled=true}일
 * 때만 뜬다. 기본 프로필이 local이라 프로필만으로 막으면 운영에서 프로필을 빠뜨렸을 때 인증 없이 열린다.
 */
@Profile("local")
@ConditionalOnProperty(name = "app.admin-web.dev-login-enabled", havingValue = "true")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@RestController
@RequestMapping("/api/v1/dev/web-login-codes")
public class DevWebLoginCodeController {

	private final WebLoginCodes codes;
	private final UserRepository userRepository;

	public DevWebLoginCodeController(WebLoginCodes codes, UserRepository userRepository) {
		this.codes = codes;
		this.userRepository = userRepository;
	}

	@PublicApi
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<WebLoginCodeResponse> issue(@RequestParam long userId) {
		boolean activeAdmin = userRepository.findById(userId)
				.filter(u -> u.isActive() && u.getRole() == Role.ADMIN)
				.isPresent();
		if (!activeAdmin) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
		return ApiResponse.success(codes.issue(userId));
	}
}
