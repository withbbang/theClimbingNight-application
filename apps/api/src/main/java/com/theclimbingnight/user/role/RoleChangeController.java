package com.theclimbingnight.user.role;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.role.dto.RoleChangeLogResponse;
import com.theclimbingnight.user.role.dto.RoleChangeRequest;
import com.theclimbingnight.user.role.dto.RoleChangeResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@RequestMapping("/api/v1")
public class RoleChangeController {

	private final RoleChangeService roleChangeService;

	public RoleChangeController(RoleChangeService roleChangeService) {
		this.roleChangeService = roleChangeService;
	}

	@RequireRole(Role.ADMIN)
	@PutMapping("/users/{userId}/role")
	public ApiResponse<RoleChangeResponse> change(@CurrentUser AuthenticatedUser user, @PathVariable long userId,
			@Valid @RequestBody RoleChangeRequest request) {
		return ApiResponse.success(roleChangeService.change(user.id(), userId, request.role()));
	}

	@RequireRole(Role.ADMIN)
	@GetMapping("/role-changes")
	public ApiResponse<PageResponse<RoleChangeLogResponse>> logs(
			@RequestParam(defaultValue = "0") @Min(0) @Max(10000) int page,
			@RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
		return ApiResponse.success(roleChangeService.logs(page, size));
	}
}
