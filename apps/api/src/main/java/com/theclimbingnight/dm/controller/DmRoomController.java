package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.dm.dto.DmDirectOpenRequest;
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.service.DmRoomCommandService;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm/rooms")
public class DmRoomController {

	private final DmRoomCommandService commandService;

	public DmRoomController(DmRoomCommandService commandService) {
		this.commandService = commandService;
	}

	/** 새로 만들면 201, 이미 있으면 200. */
	@RequireRole(Role.USER)
	@PostMapping("/direct")
	public ResponseEntity<ApiResponse<DmRoomResponse>> openDirect(@CurrentUser AuthenticatedUser user,
			@Valid @RequestBody DmDirectOpenRequest request) {
		DmRoomCommandService.OpenResult result = commandService.openDirect(user.id(), request.userId());
		return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
				.body(ApiResponse.success(result.room()));
	}

	@RequireRole(Role.USER)
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<DmRoomResponse> createGroup(@CurrentUser AuthenticatedUser user,
			@Valid @RequestBody DmGroupCreateRequest request) {
		return ApiResponse.success(commandService.createGroup(user.id(), request));
	}
}
