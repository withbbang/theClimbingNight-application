package com.theclimbingnight.dm.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.service.DmMessageMapper;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class DmEventPublisherTest {

	private static final Instant NOW = Instant.parse("2026-12-01T03:00:00Z");
	private static final long ROOM = 7L;
	private static final long SENDER = 1L;
	private static final String CLIENT_ID = "11111111-2222-3333-4444-555555555555";

	private final DmSocketRegistry registry = mock(DmSocketRegistry.class);
	private final DmMessageRepository messages = mock(DmMessageRepository.class);
	private final DmRoomMemberRepository members = mock(DmRoomMemberRepository.class);
	private final UserRepository users = mock(UserRepository.class);
	private final UserAvatars avatars = mock(UserAvatars.class);
	private final JsonMapper json = JsonMapper.builder().build();
	private DmEventPublisher publisher;

	@BeforeEach
	void setUp() {
		User sender = User.create("보낸이");
		ReflectionTestUtils.setField(sender, "id", SENDER);
		given(users.findAllById(any())).willReturn(List.of(sender));
		given(avatars.of(any())).willReturn(Map.of());
		publisher = new DmEventPublisher(registry, messages, members, new DmMessageMapper(users, avatars,
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class)), json,
				mock(PlatformTransactionManager.class));
	}

	private static DmMessage text(long id) {
		DmMessage message = DmMessage.text(ROOM, SENDER, "안녕", CLIENT_ID);
		ReflectionTestUtils.setField(message, "id", id);
		ReflectionTestUtils.setField(message, "createdAt", NOW);
		return message;
	}

	private static DmRoomMember active(long userId, long visibleFrom) {
		return DmRoomMember.join(ROOM, userId, visibleFrom, NOW);
	}

	private static DmRoomMember left(long userId) {
		DmRoomMember member = DmRoomMember.join(ROOM, userId, 0, NOW);
		member.leave(5, NOW);
		return member;
	}

	/** 받는 사람 id → 받은 JSON. 한 사람이 두 번 받으면 실패한다. */
	private Map<Long, JsonNode> sent() {
		@SuppressWarnings("unchecked")
		ArgumentCaptor<Collection<Long>> ids = ArgumentCaptor.forClass(Collection.class);
		ArgumentCaptor<String> bodies = ArgumentCaptor.forClass(String.class);
		verify(registry, atLeastOnce()).send(ids.capture(), bodies.capture());
		Map<Long, JsonNode> result = new HashMap<>();
		for (int i = 0; i < ids.getAllValues().size(); i++) {
			JsonNode node = json.readTree(bodies.getAllValues().get(i));
			for (Long id : ids.getAllValues().get(i)) {
				assertThat(result.put(id, node)).as("user %d가 두 번 받음", id).isNull();
			}
		}
		return result;
	}

	@Test
	void 새_메시지는_볼_수_있는_활성_멤버에게만_가고_clientMessageId는_보낸_사람만_받는다() {
		// given: 2는 활성, 3은 나감, 4는 이 메시지 뒤부터 보이게 초대됨
		given(messages.findById(10L)).willReturn(Optional.of(text(10L)));
		given(members.findAllByRoomId(ROOM)).willReturn(
				List.of(active(SENDER, 0), active(2L, 0), left(3L), active(4L, 10)));

		// when
		publisher.messageCreated(new DmMessageCreatedEvent(ROOM, 10L));

		// then
		Map<Long, JsonNode> sent = sent();
		assertThat(sent).containsOnlyKeys(SENDER, 2L);
		JsonNode mine = sent.get(SENDER);
		assertThat(mine.get("type").asString()).isEqualTo("dm.message.created");
		assertThat(mine.get("data").get("roomId").asLong()).isEqualTo(ROOM);
		assertThat(mine.get("data").get("message").get("id").asLong()).isEqualTo(10L);
		assertThat(mine.get("data").get("message").get("clientMessageId").asString()).isEqualTo(CLIENT_ID);
		assertThat(mine.get("data").get("message").get("createdAt").isString()).isTrue();
		JsonNode others = sent.get(2L);
		assertThat(others.get("data").get("message").get("clientMessageId").isNull()).isTrue();
		assertThat(others.get("data").get("message").get("body").asString()).isEqualTo("안녕");
	}

	@Test
	void 일대일에서_나갔다가_새_메시지로_되살아난_상대도_받는다() {
		// given: 2는 3번 메시지까지 보고 나갔다가 보낸 사람의 새 메시지로 되살아났다
		DmRoomMember revived = DmRoomMember.join(ROOM, 2L, 0, NOW);
		revived.leave(3, NOW);
		revived.resetVisibleFrom(3);
		revived.revive();
		given(messages.findById(10L)).willReturn(Optional.of(text(10L)));
		given(members.findAllByRoomId(ROOM)).willReturn(List.of(active(SENDER, 0), revived));

		// when
		publisher.messageCreated(new DmMessageCreatedEvent(ROOM, 10L));

		// then
		assertThat(sent()).containsOnlyKeys(SENDER, 2L);
	}

	@Test
	void 메시지가_없으면_아무것도_보내지_않는다() {
		// given
		given(messages.findById(10L)).willReturn(Optional.empty());
		given(members.findAllByRoomId(ROOM)).willReturn(List.of(active(SENDER, 0), active(2L, 0)));

		// when
		publisher.messageCreated(new DmMessageCreatedEvent(ROOM, 10L));
		publisher.messageUpdated(new DmMessageUpdatedEvent(ROOM, 10L));

		// then
		verify(registry, never()).send(anyCollection(), anyString());
	}

	@Test
	void 바뀐_메시지는_다시_읽은_값으로_모두에게_같은_내용이_간다() {
		// given: 지운 메시지
		DmMessage deleted = text(10L);
		deleted.delete(NOW);
		given(messages.findById(10L)).willReturn(Optional.of(deleted));
		given(members.findAllByRoomId(ROOM)).willReturn(
				List.of(active(SENDER, 0), active(2L, 0), left(3L), active(4L, 10)));

		// when
		publisher.messageUpdated(new DmMessageUpdatedEvent(ROOM, 10L));

		// then
		Map<Long, JsonNode> sent = sent();
		assertThat(sent).containsOnlyKeys(SENDER, 2L);
		assertThat(sent.get(SENDER)).isEqualTo(sent.get(2L));
		JsonNode node = sent.get(2L);
		assertThat(node.get("type").asString()).isEqualTo("dm.message.updated");
		assertThat(node.get("data").get("roomId").asLong()).isEqualTo(ROOM);
		JsonNode message = node.get("data").get("message");
		assertThat(message.get("id").asLong()).isEqualTo(10L);
		assertThat(message.get("status").asString()).isEqualTo("DELETED");
		assertThat(message.get("body").isNull()).isTrue();
		assertThat(message.get("clientMessageId").isNull()).isTrue();
	}

	@Test
	void 읽음은_활성_멤버_모두에게_간다() {
		// given
		given(members.findAllByRoomId(ROOM)).willReturn(List.of(active(SENDER, 0), active(2L, 0), left(3L)));

		// when
		publisher.roomRead(new DmRoomReadEvent(ROOM, 2L, 10L));

		// then
		Map<Long, JsonNode> sent = sent();
		assertThat(sent).containsOnlyKeys(SENDER, 2L);
		JsonNode node = sent.get(SENDER);
		assertThat(node.get("type").asString()).isEqualTo("dm.room.read");
		assertThat(node.get("data").get("roomId").asLong()).isEqualTo(ROOM);
		assertThat(node.get("data").get("userId").asLong()).isEqualTo(2L);
		assertThat(node.get("data").get("lastReadMessageId").asLong()).isEqualTo(10L);
	}

	@Test
	void 방_변경은_활성_멤버와_방금_나간_사람에게_간다() {
		// given: 3은 이번에 나갔고, 5는 예전에 나갔다
		given(members.findAllByRoomId(ROOM)).willReturn(
				List.of(active(SENDER, 0), active(2L, 0), left(3L), left(5L)));

		// when
		publisher.roomUpdated(new DmRoomUpdatedEvent(ROOM, Set.of(3L)));

		// then
		Map<Long, JsonNode> sent = sent();
		assertThat(sent).containsOnlyKeys(SENDER, 2L, 3L);
		assertThat(new HashSet<>(sent.values())).hasSize(1);
		JsonNode node = sent.get(3L);
		assertThat(node.get("type").asString()).isEqualTo("dm.room.updated");
		assertThat(node.get("data").get("roomId").asLong()).isEqualTo(ROOM);
		assertThat(node.get("data").size()).isEqualTo(1);
	}

	@Test
	void 사진_실패는_올린_사람에게만_간다() {
		// when
		publisher.imageFailed(new DmImageFailedEvent(ROOM, 33L, SENDER, CLIENT_ID));

		// then: 다른 멤버는 받지 않고, 방 멤버를 조회하지도 않는다
		Map<Long, JsonNode> sent = sent();
		assertThat(sent).containsOnlyKeys(SENDER);
		JsonNode node = sent.get(SENDER);
		assertThat(node.get("type").asString()).isEqualTo("dm.image.failed");
		assertThat(node.get("data").get("roomId").asLong()).isEqualTo(ROOM);
		assertThat(node.get("data").get("mediaId").asLong()).isEqualTo(33L);
		assertThat(node.get("data").get("clientMessageId").asString()).isEqualTo(CLIENT_ID);
		assertThat(node.get("data").size()).isEqualTo(3);
		verify(members, never()).findAllByRoomId(org.mockito.ArgumentMatchers.anyLong());
	}
}
