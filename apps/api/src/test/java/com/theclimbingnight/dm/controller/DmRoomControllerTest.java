package com.theclimbingnight.dm.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.AuthProperties;
import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.web.AuthInterceptor;
import com.theclimbingnight.auth.web.CurrentUserArgumentResolver;
import com.theclimbingnight.common.GlobalExceptionHandler;
import com.theclimbingnight.common.config.ClockConfig;
import com.theclimbingnight.common.config.WebConfig;
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.service.DmRoomCommandService;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(DmRoomController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class DmRoomControllerTest {

	@Autowired MockMvc mockMvc;
	@Autowired JwtTokenService jwtTokenService;

	@MockitoBean UserRepository userRepository;
	@MockitoBean DmRoomCommandService commandService;

	private String bearer(long id) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", Role.USER);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	private static DmRoomResponse room() {
		return new DmRoomResponse(7L, "DIRECT", null, List.of(), false, 0L);
	}

	@Test
	void open_direct_status_200_or_201() throws Exception {
		String bearer = bearer(1L);
		given(commandService.openDirect(1L, 2L)).willReturn(new DmRoomCommandService.OpenResult(room(), true));
		given(commandService.openDirect(1L, 3L)).willReturn(new DmRoomCommandService.OpenResult(room(), false));

		mockMvc.perform(post("/api/v1/dm/rooms/direct").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content("{\"userId\":2}"))
				.andExpect(status().isCreated()).andExpect(jsonPath("$.data.id").value(7));
		mockMvc.perform(post("/api/v1/dm/rooms/direct").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content("{\"userId\":3}"))
				.andExpect(status().isOk()).andExpect(jsonPath("$.data.id").value(7));
	}

	@Test
	void create_group_is_201() throws Exception {
		String bearer = bearer(1L);
		given(commandService.createGroup(eq(1L), any(DmGroupCreateRequest.class))).willReturn(room());

		mockMvc.perform(post("/api/v1/dm/rooms").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"팟\",\"memberIds\":[2,3]}"))
				.andExpect(status().isCreated());
	}

	@Test
	void anonymous_401() throws Exception {
		mockMvc.perform(post("/api/v1/dm/rooms/direct").contentType(MediaType.APPLICATION_JSON)
				.content("{\"userId\":2}")).andExpect(status().isUnauthorized());
		mockMvc.perform(post("/api/v1/dm/rooms").contentType(MediaType.APPLICATION_JSON)
				.content("{\"memberIds\":[2,3]}")).andExpect(status().isUnauthorized());
	}
}
