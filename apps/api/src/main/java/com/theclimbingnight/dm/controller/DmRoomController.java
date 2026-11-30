package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.dm.dto.DmDirectOpenRequest;
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmInviteRequest;
import com.theclimbingnight.dm.dto.DmReadRequest;
import com.theclimbingnight.dm.dto.DmRenameRequest;
import com.theclimbingnight.dm.dto.DmRoomSettingsRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.dto.DmRoomSummaryResponse;
import com.theclimbingnight.dm.dto.DmUnreadCountResponse;
import com.theclimbingnight.dm.service.DmReadService;
import com.theclimbingnight.dm.service.DmRoomQueryService;
import com.theclimbingnight.dm.service.DmRoomCommandService;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm")
public class DmRoomController {

	private final DmRoomCommandService commandService;
	private final DmRoomQueryService queryService;
	private final DmReadService readService;

	public DmRoomController(DmRoomCommandService commandService, DmRoomQueryService queryService,
			DmReadService readService) {
		this.commandService = commandService;
		this.queryService = queryService;
		this.readService = readService;
	}

	/** 새로 만들면 201, 이미 있으면 200. */
	@RequireRole(Role.USER)
	@PostMapping("/rooms/direct")
	public ResponseEntity<ApiResponse<DmRoomResponse>> openDirect(@CurrentUser AuthenticatedUser user,
			@Valid @RequestBody DmDirectOpenRequest request) {
		DmRoomCommandService.OpenResult result = commandService.openDirect(user.id(), request.userId());
		return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
				.body(ApiResponse.success(result.room()));
	}

	@RequireRole(Role.USER)
	@PostMapping("/rooms")
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<DmRoomResponse> createGroup(@CurrentUser AuthenticatedUser user,
			@Valid @RequestBody DmGroupCreateRequest request) {
		return ApiResponse.success(commandService.createGroup(user.id(), request));
	}

	@RequireRole(Role.USER)
	@GetMapping("/rooms")
	public ApiResponse<CursorResponse<DmRoomSummaryResponse>> list(@CurrentUser AuthenticatedUser user,
			@RequestParam(required = false) String cursor,
			@RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
		return ApiResponse.success(queryService.list(user.id(), cursor, size));
	}

	@RequireRole(Role.USER)
	@GetMapping("/rooms/{id}")
	public ApiResponse<DmRoomResponse> get(@CurrentUser AuthenticatedUser user, @PathVariable long id) {
		return ApiResponse.success(queryService.get(user.id(), id));
	}

	@RequireRole(Role.USER)
	@PutMapping("/rooms/{id}/read")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void read(@CurrentUser AuthenticatedUser user, @PathVariable long id,
			@Valid @RequestBody DmReadRequest request) {
		readService.read(user.id(), id, request.lastReadMessageId());
	}

	@RequireRole(Role.USER)
	@GetMapping("/unread-count")
	public ApiResponse<DmUnreadCountResponse> unreadCount(@CurrentUser AuthenticatedUser user) {
		return ApiResponse.success(queryService.unreadCount(user.id()));
	}

	@RequireRole(Role.USER)
	@PostMapping("/rooms/{id}/members")
	public ApiResponse<DmRoomResponse> invite(@CurrentUser AuthenticatedUser user, @PathVariable long id,
			@Valid @RequestBody DmInviteRequest request) {
		return ApiResponse.success(commandService.invite(user.id(), id, request));
	}

	@RequireRole(Role.USER)
	@DeleteMapping("/rooms/{id}/members/me")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void leave(@CurrentUser AuthenticatedUser user, @PathVariable long id) {
		commandService.leave(user.id(), id);
	}

	@RequireRole(Role.USER)
	@PatchMapping("/rooms/{id}")
	public ApiResponse<DmRoomResponse> rename(@CurrentUser AuthenticatedUser user, @PathVariable long id,
			@Valid @RequestBody DmRenameRequest request) {
		return ApiResponse.success(commandService.rename(user.id(), id, request));
	}

	@RequireRole(Role.USER)
	@PutMapping("/rooms/{id}/settings")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void settings(@CurrentUser AuthenticatedUser user, @PathVariable long id,
			@Valid @RequestBody DmRoomSettingsRequest request) {
		commandService.setMuted(user.id(), id, request.muted());
	}
}
