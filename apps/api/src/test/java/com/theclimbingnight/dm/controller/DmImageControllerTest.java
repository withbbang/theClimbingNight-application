package com.theclimbingnight.dm.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import com.theclimbingnight.dm.dto.DmImageStartRequest;
import com.theclimbingnight.dm.dto.DmImageStatusResponse;
import com.theclimbingnight.dm.dto.DmImageUploadResponse;
import com.theclimbingnight.dm.service.DmImageService;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.OffsetDateTime;
import java.util.Map;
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

@WebMvcTest(DmImageController.class)
@Import({WebConfig.class, AuthInterceptor.class, CurrentUserArgumentResolver.class, JwtTokenService.class,
		ClockConfig.class, GlobalExceptionHandler.class})
@EnableConfigurationProperties(AuthProperties.class)
class DmImageControllerTest {

	private static final String CID = "123e4567-e89b-12d3-a456-426614174000";

	@Autowired MockMvc mockMvc;
	@Autowired JwtTokenService jwtTokenService;

	@MockitoBean UserRepository userRepository;
	@MockitoBean DmImageService service;

	private String bearer(long id) {
		User user = User.create("climber");
		ReflectionTestUtils.setField(user, "id", id);
		ReflectionTestUtils.setField(user, "role", Role.USER);
		given(userRepository.findById(id)).willReturn(Optional.of(user));
		return "Bearer " + jwtTokenService.issueAccessToken(id).token();
	}

	private static String body(String contentType, long byteSize) {
		return "{\"clientMessageId\":\"" + CID + "\",\"contentType\":\"" + contentType + "\",\"byteSize\":" + byteSize
				+ "}";
	}

	@Test
	void 시작하면_201과_업로드_주소를_준다() throws Exception {
		// given
		String bearer = bearer(1L);
		given(service.start(eq(1L), eq(7L), any(DmImageStartRequest.class))).willReturn(new DmImageUploadResponse(5L,
				"UPLOADING", "https://r2/put", Map.of("Content-Type", "image/jpeg"), OffsetDateTime.now()));

		// when / then
		mockMvc.perform(post("/api/v1/dm/rooms/7/images").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body("image/jpeg", 15_728_640)))
				.andExpect(status().isCreated()).andExpect(jsonPath("$.data.mediaId").value(5))
				.andExpect(jsonPath("$.data.status").value("UPLOADING"))
				.andExpect(jsonPath("$.data.url").value("https://r2/put"));
	}

	@Test
	void jpeg가_아니면_400이다() throws Exception {
		mockMvc.perform(post("/api/v1/dm/rooms/7/images").header("Authorization", bearer(1L))
				.contentType(MediaType.APPLICATION_JSON).content(body("image/png", 1000)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("COMMON_VALIDATION_FAILED"));
		verify(service, never()).start(anyLong(), anyLong(), any());
	}

	@Test
	void 크기가_15MB를_넘거나_0이면_400이다() throws Exception {
		String bearer = bearer(1L);
		mockMvc.perform(post("/api/v1/dm/rooms/7/images").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body("image/jpeg", 15_728_641)))
				.andExpect(status().isBadRequest());
		mockMvc.perform(post("/api/v1/dm/rooms/7/images").header("Authorization", bearer)
				.contentType(MediaType.APPLICATION_JSON).content(body("image/jpeg", 0)))
				.andExpect(status().isBadRequest());
		verify(service, never()).start(anyLong(), anyLong(), any());
	}

	@Test
	void 로그인하지_않으면_401이다() throws Exception {
		mockMvc.perform(post("/api/v1/dm/rooms/7/images").contentType(MediaType.APPLICATION_JSON)
				.content(body("image/jpeg", 1000))).andExpect(status().isUnauthorized());
		mockMvc.perform(post("/api/v1/dm/images/5/complete")).andExpect(status().isUnauthorized());
		mockMvc.perform(get("/api/v1/dm/images/5")).andExpect(status().isUnauthorized());
	}

	@Test
	void complete는_200과_상태를_준다() throws Exception {
		// given
		String bearer = bearer(1L);
		given(service.complete(1L, 5L)).willReturn(new DmImageStatusResponse(5L, "PROCESSING", null, null));

		// when / then
		mockMvc.perform(post("/api/v1/dm/images/5/complete").header("Authorization", bearer))
				.andExpect(status().isOk()).andExpect(jsonPath("$.data.status").value("PROCESSING"));
	}

	@Test
	void 상태_조회는_200이다() throws Exception {
		// given
		String bearer = bearer(1L);
		given(service.status(1L, 5L)).willReturn(new DmImageStatusResponse(5L, "READY", 9L, null));

		// when / then
		mockMvc.perform(get("/api/v1/dm/images/5").header("Authorization", bearer)).andExpect(status().isOk())
				.andExpect(jsonPath("$.data.messageId").value(9));
	}
}
