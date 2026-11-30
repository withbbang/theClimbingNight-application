package com.theclimbingnight.user.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.user.dto.UserSearchResponse;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.service.UserSearchService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/users")
public class UserSearchController {

	private final UserSearchService userSearchService;

	public UserSearchController(UserSearchService userSearchService) {
		this.userSearchService = userSearchService;
	}

	@RequireRole(Role.USER)
	@GetMapping
	public ApiResponse<List<UserSearchResponse>> search(@CurrentUser AuthenticatedUser user,
			@RequestParam String nickname, @RequestParam(defaultValue = "20") @Min(1) @Max(20) int size) {
		return ApiResponse.success(userSearchService.search(user.id(), nickname, size));
	}
}
