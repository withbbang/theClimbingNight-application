package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.service.DmMessageCommandService;
import com.theclimbingnight.dm.service.DmMessageQueryService;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm")
public class DmMessageController {

	private final DmMessageCommandService commandService;

	private final DmMessageQueryService queryService;

	public DmMessageController(DmMessageCommandService commandService, DmMessageQueryService queryService) {
		this.commandService = commandService;
		this.queryService = queryService;
	}

	/** cursor는 이전 메시지(최신 순), after는 재연결 뒤 빈 구간 채우기(오래된 순, size 무시). 둘을 함께 줄 수 없다. */
	@RequireRole(Role.USER)
	@GetMapping("/rooms/{id}/messages")
	public ApiResponse<CursorResponse<DmMessageResponse>> list(@CurrentUser AuthenticatedUser user,
			@PathVariable long id, @RequestParam(required = false) String cursor,
			@RequestParam(required = false) Long after,
			@RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
		if (after != null && cursor != null && !cursor.isEmpty()) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED,
					List.of(new ApiResponse.FieldReason("after", "cursor와 함께 쓸 수 없습니다.")));
		}
		return ApiResponse.success(queryService.list(user.id(), id, cursor, after, size));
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
