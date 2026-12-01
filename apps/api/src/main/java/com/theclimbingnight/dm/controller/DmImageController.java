package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.dm.dto.DmImageStartRequest;
import com.theclimbingnight.dm.dto.DmImageStatusResponse;
import com.theclimbingnight.dm.dto.DmImageUploadResponse;
import com.theclimbingnight.dm.service.DmImageService;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm")
public class DmImageController {

	private final DmImageService service;

	public DmImageController(DmImageService service) {
		this.service = service;
	}

	@RequireRole(Role.USER)
	@PostMapping("/rooms/{roomId}/images")
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<DmImageUploadResponse> start(@CurrentUser AuthenticatedUser user, @PathVariable long roomId,
			@Valid @RequestBody DmImageStartRequest request) {
		return ApiResponse.success(service.start(user.id(), roomId, request));
	}

	@RequireRole(Role.USER)
	@PostMapping("/images/{mediaId}/complete")
	public ApiResponse<DmImageStatusResponse> complete(@CurrentUser AuthenticatedUser user,
			@PathVariable long mediaId) {
		return ApiResponse.success(service.complete(user.id(), mediaId));
	}

	@RequireRole(Role.USER)
	@GetMapping("/images/{mediaId}")
	public ApiResponse<DmImageStatusResponse> status(@CurrentUser AuthenticatedUser user,
			@PathVariable long mediaId) {
		return ApiResponse.success(service.status(user.id(), mediaId));
	}
}
