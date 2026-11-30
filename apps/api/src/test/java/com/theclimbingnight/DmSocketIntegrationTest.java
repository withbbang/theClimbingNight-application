package com.theclimbingnight;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.dm.realtime.DmSocketRegistry;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * 실제 포트로 티켓 발급 → 핸드셰이크 → 탈퇴 시 닫기를 확인한다. H2를 다른 통합 테스트와 같이 쓰므로
 * 만든 사용자는 끝에 지우고, 닉네임은 이 클래스 전용 접두사("소켓연결")로 둔다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
		properties = "app.scheduling.enabled=false")
class DmSocketIntegrationTest {

	private static final Pattern TICKET = Pattern.compile("\"ticket\"\\s*:\\s*\"([^\"]+)\"");
	private static final Duration WAIT = Duration.ofSeconds(5);

	@LocalServerPort int port;
	@Autowired UserRepository userRepository;
	@Autowired UserService userService;
	@Autowired JwtTokenService jwtTokenService;
	@Autowired DmSocketRegistry registry;

	private final HttpClient http = HttpClient.newHttpClient();
	private final StandardWebSocketClient wsClient = new StandardWebSocketClient();
	private final List<WebSocketSession> opened = new ArrayList<>();
	private User alice;
	private User bob;

	@BeforeEach
	void setUp() {
		alice = userRepository.save(User.create("소켓연결A"));
		bob = userRepository.save(User.create("소켓연결B"));
	}

	@AfterEach
	void tearDown() throws Exception {
		for (WebSocketSession session : opened) {
			if (session.isOpen()) {
				session.close();
			}
		}
		await(() -> registry.connectionCount(alice.getId()) == 0 && registry.connectionCount(bob.getId()) == 0);
		userRepository.deleteAllById(List.of(alice.getId(), bob.getId()));
	}

	@Test
	void 티켓으로_연결하면_연결_목록에_들어간다() throws Exception {
		// when
		Client client = connect(issueTicket(alice));

		// then
		assertThat(client.session.isOpen()).isTrue();
		await(() -> registry.connectionCount(alice.getId()) == 1);
		assertThat(registry.connectionCount(alice.getId())).isEqualTo(1);
	}

	@Test
	void 이미_쓴_티켓으로는_다시_연결할_수_없다() throws Exception {
		// given
		String ticket = issueTicket(alice);
		connect(ticket);

		// when / then
		assertRejected(ticket);
	}

	@Test
	void 엉터리_티켓이나_티켓_없이는_연결할_수_없다() {
		// when / then
		assertRejected("not-a-ticket");
		assertThatThrownBy(() -> wsClient.execute(new Client(), new WebSocketHttpHeaders(),
				URI.create("ws://localhost:" + port + "/api/v1/dm/ws")).get(WAIT.toSeconds(), TimeUnit.SECONDS))
				.isInstanceOf(ExecutionException.class).hasStackTraceContaining("401");
	}

	@Test
	void 탈퇴하면_그_사용자_연결만_4003으로_닫힌다() throws Exception {
		// given
		Client aliceClient = connect(issueTicket(alice));
		Client bobClient = connect(issueTicket(bob));
		await(() -> registry.connectionCount(alice.getId()) == 1 && registry.connectionCount(bob.getId()) == 1);

		// when
		userService.withdraw(alice.getId());

		// then
		CloseStatus closed = aliceClient.closed.get(WAIT.toSeconds(), TimeUnit.SECONDS);
		assertThat(closed.getCode()).isEqualTo(4003);
		assertThat(bobClient.session.isOpen()).isTrue();
		assertThat(bobClient.closed).isNotDone();
		assertThat(registry.connectionCount(bob.getId())).isEqualTo(1);
	}

	@Test
	void 티켓을_받은_뒤_탈퇴했으면_연결할_수_없다() throws Exception {
		// given
		String ticket = issueTicket(alice);
		userService.withdraw(alice.getId());

		// when / then
		assertRejected(ticket);
	}

	@Test
	void 티켓_발급은_로그인이_필요하다() throws Exception {
		// when
		HttpResponse<String> response = http.send(ticketRequest(null), HttpResponse.BodyHandlers.ofString());

		// then
		assertThat(response.statusCode()).isEqualTo(401);
		assertThat(response.body()).contains("AUTH_REQUIRED");
	}

	@Test
	void 탈퇴한_사용자는_티켓을_받을_수_없다() throws Exception {
		// given
		String token = jwtTokenService.issueAccessToken(alice.getId()).token();
		userService.withdraw(alice.getId());

		// when
		HttpResponse<String> response = http.send(ticketRequest(token), HttpResponse.BodyHandlers.ofString());

		// then
		assertThat(response.statusCode()).isEqualTo(401);
	}

	private HttpRequest ticketRequest(String token) {
		HttpRequest.Builder builder = HttpRequest.newBuilder(
				URI.create("http://localhost:" + port + "/api/v1/dm/ws-tickets"))
				.POST(HttpRequest.BodyPublishers.noBody());
		if (token != null) {
			builder.header("Authorization", "Bearer " + token);
		}
		return builder.build();
	}

	private String issueTicket(User user) throws Exception {
		String token = jwtTokenService.issueAccessToken(user.getId()).token();
		HttpResponse<String> response = http.send(ticketRequest(token), HttpResponse.BodyHandlers.ofString());
		assertThat(response.statusCode()).isEqualTo(201);
		assertThat(response.body()).contains("\"success\":true").contains("\"expiresAt\"");
		Matcher matcher = TICKET.matcher(response.body());
		assertThat(matcher.find()).isTrue();
		return matcher.group(1);
	}

	private Client connect(String ticket) throws Exception {
		Client client = new Client();
		client.session = wsClient.execute(client, new WebSocketHttpHeaders(), wsUri(ticket))
				.get(WAIT.toSeconds(), TimeUnit.SECONDS);
		opened.add(client.session);
		return client;
	}

	private void assertRejected(String ticket) {
		assertThatThrownBy(() -> wsClient.execute(new Client(), new WebSocketHttpHeaders(), wsUri(ticket))
				.get(WAIT.toSeconds(), TimeUnit.SECONDS))
				.isInstanceOf(ExecutionException.class).hasStackTraceContaining("401");
	}

	private URI wsUri(String ticket) {
		return URI.create("ws://localhost:" + port + "/api/v1/dm/ws?ticket=" + ticket);
	}

	private static void await(BooleanSupplier condition) throws InterruptedException {
		long deadline = System.nanoTime() + WAIT.toNanos();
		while (!condition.getAsBoolean() && System.nanoTime() < deadline) {
			Thread.sleep(20);
		}
	}

	static class Client extends TextWebSocketHandler {

		final CompletableFuture<CloseStatus> closed = new CompletableFuture<>();
		WebSocketSession session;

		@Override
		public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
			closed.complete(status);
		}
	}
}
