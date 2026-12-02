package com.theclimbingnight.attendance.dto;

import com.theclimbingnight.attendance.entity.AttendanceResult;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record AttendanceBulkCorrectRequest(
		@NotNull @Size(min = 1, max = 100) List<@NotNull Long> attendanceIds,
		@NotNull AttendanceResult result) {
}
