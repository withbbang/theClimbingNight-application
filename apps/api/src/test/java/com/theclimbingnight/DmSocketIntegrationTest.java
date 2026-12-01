package com.theclimbingnight;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.realtime.DmSocketRegistry;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.DmImagePoster;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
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
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 사진 주소(presigned GET)를 만들려고 R2 설정에 가짜 값을 넣는다. 서명은 로컬 계산이라 네트워크를 쓰지 않는다.
 * 실제 포트로 티켓 발급 → 핸드셰이크 → 탈퇴 시 닫기, REST 요청이 커밋된 뒤의 DM 이벤트를 확인한다. H2를 다른 통합 테스트와 같이 쓰므로
 * 만든 사용자는 끝에 지우고, 닉네임은 이 클래스 전용 접두사("소켓연결")로 둔다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
		properties = { "app.scheduling.enabled=false", "app.media.account-id=acc", "app.media.access-key-id=ak",
				"app.media.secret-access-key=sk", "app.media.incoming-bucket=media-in",
				"app.media.public-bucket=media-pub", "app.media.public-base-url=https://media.example" })
class DmSocketIntegrationTest {

	private static final Pattern TICKET = Pattern.compile("\"ticket\"\\s*:\\s*\"([^\"]+)\"");
	private static final Duration WAIT = Duration.ofSeconds(5);

	@LocalServerPort int port;
	@Autowired UserRepository userRepository;
	@Autowired UserService userService;
	@Autowired JwtTokenService jwtTokenService;
	@Autowired DmSocketRegistry registry;
	@Autowired DmRoomRepository roomRepository;
	@Autowired DmRoomMemberRepository memberRepository;
	@Autowired DmMessageRepository messageRepository;
	@Autowired UserBlockRepository blockRepository;
	@Autowired DmMediaRepository mediaRepository;
	@Autowired MediaJobRepository jobRepository;
	@Autowired DmImagePoster poster;
	@Autowired JsonMapper jsonMapper;
	@Autowired Clock clock;

	private final HttpClient http = HttpClient.newHttpClient();
	private final StandardWebSocketClient wsClient = new StandardWebSocketClient();
	private final List<WebSocketSession> opened = new ArrayList<>();
	private User alice;
	private User bob;
	private Long roomId;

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
		blockRepository.deleteAll(blockRepository.findAll().stream()
				.filter(b -> b.getBlockerId().equals(alice.getId()) || b.getBlockerId().equals(bob.getId())).toList());
		if (roomId != null) {
			List<DmMedia> media = mediaRepository.findAll().stream().filter(m -> roomId.equals(m.getRoomId()))
					.toList();
			List<Long> mediaIds = media.stream().map(DmMedia::getId).toList();
			jobRepository.deleteAll(jobRepository.findAll().stream().filter(j -> j.getTargetType()
					== MediaTargetType.DM_MEDIA && mediaIds.contains(j.getTargetId())).toList());
			messageRepository.deleteAll(messageRepository.findAll().stream()
					.filter(m -> roomId.equals(m.getRoomId())).toList());
			mediaRepository.deleteAll(media);
			memberRepository.deleteAll(memberRepository.findAllByRoomId(roomId));
			roomRepository.deleteById(roomId);
		}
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

	@Test
	void 보낸_메시지는_커밋된_뒤_상대_연결로_간다() throws Exception {
		// given
		openDirectRoom();
		Client bobClient = connect(issueTicket(bob));
		Client aliceClient = connect(issueTicket(alice));
		await(() -> registry.connectionCount(alice.getId()) == 1 && registry.connectionCount(bob.getId()) == 1);

		// when
		JsonNode sent = sendText(alice, "안녕");

		// then: 상대는 clientMessageId 없이, 보낸 사람의 다른 연결은 clientMessageId와 함께 받는다
		JsonNode event = bobClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.message.created");
		assertThat(event.get("data").get("roomId").asLong()).isEqualTo(roomId);
		JsonNode message = event.get("data").get("message");
		assertThat(message.get("id").asLong()).isEqualTo(sent.get("id").asLong());
		assertThat(message.get("body").asString()).isEqualTo("안녕");
		assertThat(message.get("createdAt").asString()).isEqualTo(sent.get("createdAt").asString());
		assertThat(message.get("clientMessageId").isNull()).isTrue();
		JsonNode mine = aliceClient.next().get("data").get("message");
		assertThat(mine.get("clientMessageId").asString()).isEqualTo(sent.get("clientMessageId").asString());
	}

	@Test
	void 롤백된_보내기는_이벤트가_없다() throws Exception {
		// given: 차단 때문에 보내기가 403 DM_CANNOT_SEND로 롤백된다
		openDirectRoom();
		Client bobClient = connect(issueTicket(bob));
		await(() -> registry.connectionCount(bob.getId()) == 1);
		UserBlock block = blockRepository.save(UserBlock.of(bob.getId(), alice.getId(), clock.instant()));
		HttpResponse<String> rejected = http.send(sendRequest(alice, "막힘"), HttpResponse.BodyHandlers.ofString());
		assertThat(rejected.statusCode()).isEqualTo(403);
		assertThat(rejected.body()).contains("DM_CANNOT_SEND");

		// when: 차단을 풀고 다시 보낸다
		blockRepository.delete(block);
		JsonNode sent = sendText(alice, "통과");

		// then: 처음 받는 이벤트가 성공한 보내기다
		JsonNode event = bobClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.message.created");
		assertThat(event.get("data").get("message").get("id").asLong()).isEqualTo(sent.get("id").asLong());
	}

	@Test
	void 지우면_상대가_DELETED_상태의_메시지를_받는다() throws Exception {
		// given
		openDirectRoom();
		Client bobClient = connect(issueTicket(bob));
		await(() -> registry.connectionCount(bob.getId()) == 1);
		long messageId = sendText(alice, "지울 글").get("id").asLong();
		assertThat(bobClient.next().get("type").asString()).isEqualTo("dm.message.created");

		// when
		HttpResponse<String> deleted = http.send(authorized(alice, "/api/v1/dm/messages/" + messageId)
				.DELETE().build(), HttpResponse.BodyHandlers.ofString());
		assertThat(deleted.statusCode()).isEqualTo(204);

		// then
		JsonNode event = bobClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.message.updated");
		JsonNode message = event.get("data").get("message");
		assertThat(message.get("id").asLong()).isEqualTo(messageId);
		assertThat(message.get("status").asString()).isEqualTo("DELETED");
		assertThat(message.get("body").isNull()).isTrue();
	}

	@Test
	void 상대가_읽으면_보낸_사람이_읽음_이벤트를_받는다() throws Exception {
		// given
		openDirectRoom();
		Client aliceClient = connect(issueTicket(alice));
		await(() -> registry.connectionCount(alice.getId()) == 1);
		long messageId = sendText(alice, "읽어 줘").get("id").asLong();
		assertThat(aliceClient.next().get("type").asString()).isEqualTo("dm.message.created");

		// when
		HttpResponse<String> read = http.send(authorized(bob, "/api/v1/dm/rooms/" + roomId + "/read")
				.header("Content-Type", "application/json")
				.PUT(HttpRequest.BodyPublishers.ofString("{\"lastReadMessageId\":" + messageId + "}")).build(),
				HttpResponse.BodyHandlers.ofString());
		assertThat(read.statusCode()).isEqualTo(204);

		// then
		JsonNode event = aliceClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.room.read");
		assertThat(event.get("data").get("roomId").asLong()).isEqualTo(roomId);
		assertThat(event.get("data").get("userId").asLong()).isEqualTo(bob.getId());
		assertThat(event.get("data").get("lastReadMessageId").asLong()).isEqualTo(messageId);
	}

	@Test
	void 게시기가_올린_사진은_상대에게_사진_주소와_함께_간다() throws Exception {
		// given
		openDirectRoom();
		Client bobClient = connect(issueTicket(bob));
		Client aliceClient = connect(issueTicket(alice));
		await(() -> registry.connectionCount(alice.getId()) == 1 && registry.connectionCount(bob.getId()) == 1);
		DmMedia media = readyMedia(alice);

		// when
		poster.publishOne(media.getId());

		// then: 상대는 clientMessageId 없이, 보낸 사람은 clientMessageId와 함께 받는다
		JsonNode event = bobClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.message.created");
		JsonNode message = event.get("data").get("message");
		assertThat(message.get("type").asString()).isEqualTo("IMAGE");
		assertThat(message.get("image").get("largeUrl").asString()).startsWith("https://");
		assertThat(message.get("clientMessageId").isNull()).isTrue();
		JsonNode mine = aliceClient.next().get("data").get("message");
		assertThat(mine.get("clientMessageId").asString()).isEqualTo(media.getClientMessageId());
	}

	@Test
	void 나간_뒤_게시되면_보낸_사람이_사진_실패_이벤트를_받는다() throws Exception {
		// given
		openDirectRoom();
		Client aliceClient = connect(issueTicket(alice));
		await(() -> registry.connectionCount(alice.getId()) == 1);
		DmMedia media = readyMedia(alice);
		HttpResponse<String> left = http.send(authorized(alice, "/api/v1/dm/rooms/" + roomId + "/members/me")
				.DELETE().build(), HttpResponse.BodyHandlers.ofString());
		assertThat(left.statusCode()).isEqualTo(204);
		assertThat(aliceClient.next().get("type").asString()).isEqualTo("dm.room.updated");

		// when
		poster.publishOne(media.getId());

		// then
		JsonNode event = aliceClient.next();
		assertThat(event.get("type").asString()).isEqualTo("dm.image.failed");
		assertThat(event.get("data").get("roomId").asLong()).isEqualTo(roomId);
		assertThat(event.get("data").get("mediaId").asLong()).isEqualTo(media.getId());
		assertThat(event.get("data").get("clientMessageId").asString()).isEqualTo(media.getClientMessageId());
	}

	private DmMedia readyMedia(User uploader) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = DmMedia.start(roomId, uploader.getId(), UUID.randomUUID().toString(),
				"uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 1000);
		media.markProcessing();
		media.markReady(1080, 720);
		return mediaRepository.save(media);
	}

	private HttpRequest.Builder authorized(User user, String path) {
		return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
				.header("Authorization", "Bearer " + jwtTokenService.issueAccessToken(user.getId()).token());
	}

	private void openDirectRoom() throws Exception {
		HttpResponse<String> response = http.send(authorized(alice, "/api/v1/dm/rooms/direct")
				.header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString("{\"userId\":" + bob.getId() + "}")).build(),
				HttpResponse.BodyHandlers.ofString());
		assertThat(response.statusCode()).isEqualTo(201);
		roomId = jsonMapper.readTree(response.body()).get("data").get("id").asLong();
	}

	private HttpRequest sendRequest(User sender, String body) {
		return authorized(sender, "/api/v1/dm/rooms/" + roomId + "/messages")
				.header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString("{\"clientMessageId\":\"" + UUID.randomUUID()
						+ "\",\"body\":\"" + body + "\"}"))
				.build();
	}

	/** REST로 보내고 응답의 data(메시지)를 돌려준다. */
	private JsonNode sendText(User sender, String body) throws Exception {
		HttpResponse<String> response = http.send(sendRequest(sender, body), HttpResponse.BodyHandlers.ofString());
		assertThat(response.statusCode()).isEqualTo(201);
		return jsonMapper.readTree(response.body()).get("data");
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

	class Client extends TextWebSocketHandler {

		final CompletableFuture<CloseStatus> closed = new CompletableFuture<>();
		final BlockingQueue<String> received = new LinkedBlockingQueue<>();
		WebSocketSession session;

		@Override
		protected void handleTextMessage(WebSocketSession session, TextMessage message) {
			received.add(message.getPayload());
		}

		/** ping을 건너뛰고 다음 이벤트를 꺼낸다. 시간 안에 안 오면 실패한다. */
		JsonNode next() throws InterruptedException {
			long deadline = System.nanoTime() + WAIT.toNanos();
			while (true) {
				String payload = received.poll(Math.max(0, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
				assertThat(payload).as("이벤트를 받지 못함").isNotNull();
				JsonNode node = jsonMapper.readTree(payload);
				if (!"ping".equals(node.get("type").asString())) {
					return node;
				}
			}
		}

		@Override
		public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
			closed.complete(status);
		}
	}
}
