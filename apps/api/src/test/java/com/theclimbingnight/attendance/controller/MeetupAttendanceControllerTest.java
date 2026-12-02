package com.theclimbingnight.attendance.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.attendance.service.AttendanceService;
import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.LongStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(MeetupAttendanceController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class MeetupAttendanceControllerTest {

	@Autowired
	MockMvc mockMvc;

	@Autowired
	JwtTokenService jwtTokenService;

	@MockitoBean
	UserRepository userRepository;

	@MockitoBean
	AttendanceService attendanceService;

	private String bearer(long id, Role role) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", role);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	private String body(int count) {
		String ids = LongStream.rangeClosed(1, count).mapToObj(Long::toString).collect(Collectors.joining(","));
		return "{\"attendanceIds\":[" + ids + "],\"result\":\"NO_SHOW\"}";
	}

	@Test
	void 운영진이_백_개를_보정하면_200이다() throws Exception {
		// given
		String bearer = bearer(1L, Role.ADMIN);
		given(attendanceService.correctAll(anyLong(), anyLong(), any(), any())).willReturn(List.of());

		// when, then
		mockMvc.perform(put("/api/v1/meetups/10/attendances").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body(100)))
				.andExpect(status().isOk());
	}

	@Test
	void 백한_개면_400이다() throws Exception {
		// given
		String bearer = bearer(1L, Role.ADMIN);

		// when, then
		mockMvc.perform(put("/api/v1/meetups/10/attendances").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body(101)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
		verify(attendanceService, never()).correctAll(anyLong(), anyLong(), any(), any());
	}

	@Test
	void 빈_목록은_400이다() throws Exception {
		// given
		String bearer = bearer(1L, Role.ADMIN);

		// when, then
		mockMvc.perform(put("/api/v1/meetups/10/attendances").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body(0)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
	}

	@Test
	void 동호회원은_403이다() throws Exception {
		// given
		String bearer = bearer(7L, Role.MEMBER);

		// when, then
		mockMvc.perform(put("/api/v1/meetups/10/attendances").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body(1)))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
		verify(attendanceService, never()).correctAll(anyLong(), anyLong(), any(), any());
	}
}
