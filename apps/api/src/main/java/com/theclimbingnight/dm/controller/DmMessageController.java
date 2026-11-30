package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.service.DmMessageCommandService;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm")
public class DmMessageController {

	private final DmMessageCommandService commandService;

	public DmMessageController(DmMessageCommandService commandService) {
		this.commandService = commandService;
	}

	@RequireRole(Role.USER)
	@PostMapping("/rooms/{id}/messages")
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<DmMessageResponse> send(@CurrentUser AuthenticatedUser user, @PathVariable long id,
			@Valid @RequestBody DmTextSendRequest request) {
		return ApiResponse.success(commandService.send(user.id(), id, request));
	}

	@RequireRole(Role.USER)
	@DeleteMapping("/messages/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@CurrentUser AuthenticatedUser user, @PathVariable long id) {
		commandService.delete(user.id(), id);
	}
}
