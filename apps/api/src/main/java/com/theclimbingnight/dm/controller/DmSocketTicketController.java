package com.theclimbingnight.dm.controller;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.dm.realtime.DmSocketTickets;
import com.theclimbingnight.dm.realtime.dto.DmSocketTicketResponse;
import com.theclimbingnight.user.entity.Role;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dm")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketTicketController {

	private final DmSocketTickets tickets;

	public DmSocketTicketController(DmSocketTickets tickets) {
		this.tickets = tickets;
	}

	/** WebSocket {@code /api/v1/dm/ws?ticket=…} 연결용 30초 일회용 티켓. */
	@RequireRole(Role.USER)
	@PostMapping("/ws-tickets")
	@ResponseStatus(HttpStatus.CREATED)
	public ApiResponse<DmSocketTicketResponse> issue(@CurrentUser AuthenticatedUser user) {
		return ApiResponse.success(tickets.issue(user.id()));
	}
}
