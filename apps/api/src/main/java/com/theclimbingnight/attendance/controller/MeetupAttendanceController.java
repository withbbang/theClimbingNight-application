package com.theclimbingnight.attendance.controller;

import com.theclimbingnight.attendance.dto.AttendanceBulkCorrectRequest;
import com.theclimbingnight.attendance.dto.AttendanceResponse;
import com.theclimbingnight.attendance.service.AttendanceService;
import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.auth.web.CurrentUser;
import com.theclimbingnight.auth.web.RequireRole;
import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.user.entity.Role;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/meetups/{id}/attendances")
public class MeetupAttendanceController {

	private final AttendanceService attendanceService;

	public MeetupAttendanceController(AttendanceService attendanceService) {
		this.attendanceService = attendanceService;
	}

	@RequireRole(Role.ADMIN)
	@PutMapping
	public ApiResponse<List<AttendanceResponse>> correctAll(@CurrentUser AuthenticatedUser user,
			@PathVariable long id, @Valid @RequestBody AttendanceBulkCorrectRequest request) {
		return ApiResponse.success(
				attendanceService.correctAll(id, user.id(), request.attendanceIds(), request.result()));
	}
}
