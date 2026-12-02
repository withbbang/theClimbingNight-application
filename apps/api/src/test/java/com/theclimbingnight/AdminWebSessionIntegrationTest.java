package com.theclimbingnight;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.auth.websession.WebSessionRepository;
import com.theclimbingnight.meetup.repository.MeetupRepository;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.ObjectMapper;

/**
 * 앱에서 받은 코드로 관리자 웹에 로그인해 쿠키로 운영진 API를 부르는 흐름을 실제 DB로 확인한다.
 * 이 테스트가 만든 사용자와 그 세션은 끝나면 직접 지운다. 닉네임은 이 클래스 전용 접두사("웹세션")로 둔다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdminWebSessionIntegrationTest {

	private static final String HOST = "admin.example.org";

	@Autowired
	MockMvc mockMvc;

	@Autowired
	ObjectMapper objectMapper;

	@Autowired
	UserRepository userRepository;

	@Autowired
	WebSessionRepository webSessionRepository;

	@Autowired
	JwtTokenService jwtTokenService;

	@Autowired
	MeetupRepository meetupRepository;

	private final List<Long> createdMeetupIds = new ArrayList<>();

	private final List<Long> createdUserIds = new ArrayList<>();

	@AfterEach
	void clean() {
		meetupRepository.deleteAllById(createdMeetupIds);
		createdMeetupIds.clear();
		webSessionRepository.deleteAll(webSessionRepository.findAll().stream()
				.filter(session -> createdUserIds.contains(session.getUserId())).toList());
		userRepository.deleteAllById(createdUserIds);
		createdUserIds.clear();
	}

	private User saveUser(String nickname, Role role) {
		User user = User.create(nickname);
		user.changeRole(role);
		User saved = userRepository.saveAndFlush(user);
		createdUserIds.add(saved.getId());
		return saved;
	}

	private static MockHttpServletRequestBuilder fromAdminWeb(MockHttpServletRequestBuilder builder) {
		return builder.header("X-Admin-Web", "1").header("Host", HOST).header("Origin", "https://" + HOST);
	}

	/** Bearer로 코드를 받아 세션 쿠키로 바꾼다. */
	private Cookie login(User admin) throws Exception {
		String bearer = "Bearer " + jwtTokenService.issueAccessToken(admin.getId()).token();
		String body = mockMvc.perform(post("/api/v1/web-login-codes").header("Authorization", bearer))
				.andExpect(status().isCreated())
				.andReturn().getResponse().getContentAsString();
		String code = objectMapper.readTree(body).at("/data/code").asText();
		Cookie cookie = mockMvc.perform(fromAdminWeb(post("/api/v1/web-sessions"))
				.header("X-Real-IP", "10.0.0." + admin.getId() % 250)
				.contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + code + "\"}"))
				.andExpect(status().isCreated())
				.andReturn().getResponse().getCookie("tcn_admin");
		assertThat(cookie).isNotNull();
		assertThat(cookie.getValue()).isNotEmpty();
		return new Cookie("tcn_admin", cookie.getValue());
	}

	@Test
	void 코드로_로그인해_회원_목록을_보고_로그아웃한다() throws Exception {
		// given
		User admin = saveUser("웹세션운영", Role.ADMIN);
		Cookie cookie = login(admin);

		// when, then
		mockMvc.perform(get("/api/v1/members").cookie(cookie)).andExpect(status().isOk());
		mockMvc.perform(get("/api/v1/users/me").cookie(cookie))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.data.id").value(admin.getId()));
		mockMvc.perform(delete("/api/v1/web-sessions/current").cookie(cookie))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.error.code").value("AUTH_CSRF_REJECTED"));
		mockMvc.perform(fromAdminWeb(delete("/api/v1/web-sessions/current")).cookie(cookie))
				.andExpect(status().isNoContent());
		mockMvc.perform(get("/api/v1/members").cookie(cookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
	}

	@Test
	void 운영진_웹_쿠키로_벙_목록을_본다() throws Exception {
		// given
		User admin = saveUser("웹세션벙목록", Role.ADMIN);
		Cookie cookie = login(admin);

		// when, then
		mockMvc.perform(get("/api/v1/meetups").param("from", "2026-11-25").param("to", "2026-12-02").cookie(cookie))
				.andExpect(status().isOk());
	}

	@Test
	void 운영진_웹_쿠키로_벙_상세를_본다() throws Exception {
		// given: 명단 비공개 벙
		User admin = saveUser("웹세션벙상세", Role.ADMIN);
		Cookie cookie = login(admin);
		OffsetDateTime startsAt = OffsetDateTime.now().plusDays(3);
		String body = "{\"title\":\"웹세션벙\",\"placeName\":\"암장\",\"startsAt\":\"" + startsAt + "\","
				+ "\"endsAt\":\"" + startsAt.plusHours(3) + "\",\"capacity\":10,\"participantsVisible\":false}";
		String created = mockMvc.perform(fromAdminWeb(post("/api/v1/meetups")).cookie(cookie)
				.contentType(MediaType.APPLICATION_JSON).content(body))
				.andExpect(status().isCreated())
				.andReturn().getResponse().getContentAsString();
		long meetupId = objectMapper.readTree(created).at("/data/id").asLong();
		createdMeetupIds.add(meetupId);

		// when, then: 운영진이므로 명단이 채워진다(빈 배열)
		mockMvc.perform(get("/api/v1/meetups/" + meetupId).cookie(cookie))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.data.meetup.id").value(meetupId))
				.andExpect(jsonPath("$.data.participants").isArray());
	}

	@Test
	void 강등되면_웹_세션이_바로_막힌다() throws Exception {
		// given
		User admin = saveUser("웹세션강등", Role.ADMIN);
		Cookie cookie = login(admin);
		mockMvc.perform(get("/api/v1/members").cookie(cookie)).andExpect(status().isOk());
		User reloaded = userRepository.findById(admin.getId()).orElseThrow();
		reloaded.changeRole(Role.MEMBER);
		userRepository.saveAndFlush(reloaded);

		// when, then
		mockMvc.perform(get("/api/v1/members").cookie(cookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		mockMvc.perform(get("/api/v1/users/me").cookie(cookie))
				.andExpect(status().isUnauthorized());
	}

	@Test
	void 쿠키만으로는_DM_탈퇴_웹_로그인_코드_API를_부를_수_없다() throws Exception {
		// given
		User admin = saveUser("웹세션탈퇴", Role.ADMIN);
		Cookie cookie = login(admin);

		// when, then
		mockMvc.perform(fromAdminWeb(delete("/api/v1/users/me")).cookie(cookie)
				.contentType(MediaType.APPLICATION_JSON).content("{}"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		mockMvc.perform(fromAdminWeb(post("/api/v1/dm/rooms/1/messages")).cookie(cookie)
				.contentType(MediaType.APPLICATION_JSON).content("{\"body\":\"hi\"}"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
		mockMvc.perform(fromAdminWeb(post("/api/v1/web-login-codes")).cookie(cookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error.code").value("AUTH_REQUIRED"));
	}
}
