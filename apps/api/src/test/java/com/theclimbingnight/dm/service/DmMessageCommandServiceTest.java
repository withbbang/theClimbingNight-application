package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmMessageCommandServiceTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final String CID = "123e4567-e89b-12d3-a456-426614174000";

	@Mock DmImageCleanup cleanup;
	@Mock UserRepository users;
	@Mock UserBlockRepository blocks;
	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageRepository messages;
	@Mock com.theclimbingnight.dm.repository.DmMediaRepository medias;
	@Mock DmRateLimiter limiter;
	@Mock UserAvatars avatars;
	@Mock ApplicationEventPublisher events;

	private DmMessageCommandService service;
	private DmRoom room;

	@BeforeEach
	void setUp() {
		Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
		DmAccess access = new DmAccess(rooms, members);
		DmMessageWriter writer = new DmMessageWriter(messages, members, events, clock);
		DmMessageMapper mapper = new DmMessageMapper(users, avatars,
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class));
		DmSendGuard guard = new DmSendGuard(rooms, members, access, users, blocks);
		service = new DmMessageCommandService(messages, medias, access, guard, writer, limiter, mapper, events,
				cleanup, clock);
		room = DmRoom.group("방", 3);
		ReflectionTestUtils.setField(room, "id", 7L);
		lenient().when(rooms.findByIdForUpdate(7L)).thenReturn(Optional.of(room));
		lenient().when(members.findByRoomIdAndUserId(7L, 3L))
				.thenReturn(Optional.of(DmRoomMember.join(7, 3, 0, NOW)));
		lenient().when(members.findAllByRoomId(7L))
				.thenReturn(List.of(DmRoomMember.join(7, 3, 0, NOW), DmRoomMember.join(7, 9, 0, NOW)));
		lenient().when(messages.save(any(DmMessage.class))).thenAnswer(inv -> {
			DmMessage m = inv.getArgument(0);
			ReflectionTestUtils.setField(m, "id", 100L);
			ReflectionTestUtils.setField(m, "createdAt", NOW);
			return m;
		});
		lenient().when(users.findAllByIdForShare(anyCollection())).thenAnswer(inv -> {
			Iterable<Long> ids = inv.getArgument(0);
			List<User> result = new ArrayList<>();
			ids.forEach(id -> result.add(user(id)));
			return result;
		});
		lenient().when(users.findAllById(anyCollection())).thenAnswer(inv -> {
			Iterable<Long> ids = inv.getArgument(0);
			List<User> result = new ArrayList<>();
			ids.forEach(id -> result.add(user(id)));
			return result;
		});
		lenient().when(avatars.of(anyCollection())).thenReturn(new HashMap<>());
	}

	private static User user(long id) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		return user;
	}

	private static DmMessage stored(long id, long roomId, long senderId, String body) {
		DmMessage m = DmMessage.text(roomId, senderId, body, CID);
		ReflectionTestUtils.setField(m, "id", id);
		ReflectionTestUtils.setField(m, "createdAt", NOW);
		return m;
	}

	private static void assertCode(Runnable call, ErrorCode code) {
		assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(code));
	}

	@Test
	void send_strips_and_appends() {
		// when
		DmMessageResponse response = service.send(3, 7, new DmTextSendRequest(CID, "  안녕  "));

		// then
		verify(limiter).acquire(3L);
		assertThat(response.id()).isEqualTo(100L);
		assertThat(response.body()).isEqualTo("안녕");
		assertThat(response.type()).isEqualTo("TEXT");
		assertThat(response.status()).isEqualTo("VISIBLE");
		assertThat(response.clientMessageId()).isEqualTo(CID);
		assertThat(response.sender().nickname()).isEqualTo("u3");
		assertThat(room.getLastMessageId()).isEqualTo(100L);
	}

	@Test
	void send_locks_room_before_saving() {
		service.send(3, 7, new DmTextSendRequest(CID, "hi"));

		InOrder order = inOrder(rooms, messages);
		order.verify(rooms).findByIdForUpdate(7L);
		order.verify(messages).save(any(DmMessage.class));
	}

	@Test
	void send_share_locks_sender_before_room_and_save() {
		service.send(3, 7, new DmTextSendRequest(CID, "hi"));

		InOrder order = inOrder(users, rooms, messages);
		order.verify(users).findAllByIdForShare(java.util.Set.of(3L));
		order.verify(rooms).findByIdForUpdate(7L);
		order.verify(messages).save(any(DmMessage.class));
	}

	@Test
	void send_by_withdrawn_sender_is_auth_required() {
		User gone = user(3);
		gone.withdraw(NOW);
		given(users.findAllByIdForShare(anyCollection())).willReturn(List.of(gone));

		assertCode(() -> service.send(3, 7, new DmTextSendRequest(CID, "hi")), ErrorCode.AUTH_REQUIRED);
		verify(rooms, never()).findByIdForUpdate(anyLong());
	}

	@Test
	void send_same_client_id_returns_existing_even_when_rate_limited() {
		given(messages.findBySenderIdAndClientMessageId(3L, CID)).willReturn(Optional.of(stored(55, 7, 3, "처음")));

		DmMessageResponse response = service.send(3, 7, new DmTextSendRequest(CID, "다시"));

		assertThat(response.id()).isEqualTo(55L);
		assertThat(response.body()).isEqualTo("처음");
		verify(limiter, never()).acquire(anyLong());
		verify(messages, never()).save(any());
	}

	@Test
	void replay_by_member_who_left_is_404() {
		given(messages.findBySenderIdAndClientMessageId(5L, CID)).willReturn(Optional.of(stored(55, 7, 5, "x")));
		DmRoomMember left = DmRoomMember.join(7, 5, 0, NOW);
		left.leave(0, NOW);
		given(members.findByRoomIdAndUserId(7L, 5L)).willReturn(Optional.of(left));

		assertCode(() -> service.send(5, 7, new DmTextSendRequest(CID, "x")), ErrorCode.COMMON_NOT_FOUND);
		verify(limiter, never()).acquire(anyLong());
	}

	@Test
	void replay_with_client_id_from_other_room_is_400() {
		given(messages.findBySenderIdAndClientMessageId(3L, CID)).willReturn(Optional.of(stored(55, 99, 3, "x")));

		assertCode(() -> service.send(3, 7, new DmTextSendRequest(CID, "x")), ErrorCode.COMMON_VALIDATION_FAILED);
		verify(limiter, never()).acquire(anyLong());
	}

	@Test
	void send_unique_violation_on_save_is_validation_failed() {
		given(messages.save(any(DmMessage.class))).willThrow(new org.springframework.dao.DataIntegrityViolationException(
				"Unique index violated: uk_dm_messages_sender_client"));

		assertCode(() -> service.send(3, 7, new DmTextSendRequest(CID, "x")), ErrorCode.COMMON_VALIDATION_FAILED);
	}

	@Test
	void send_rechecks_duplicate_after_lock() {
		given(messages.findBySenderIdAndClientMessageId(3L, CID)).willReturn(Optional.empty())
				.willReturn(Optional.of(stored(55, 7, 3, "처음")));

		DmMessageResponse response = service.send(3, 7, new DmTextSendRequest(CID, "다시"));

		assertThat(response.id()).isEqualTo(55L);
		verify(messages, never()).save(any());
	}

	private DmRoom stubDirect() {
		DmRoom direct = DmRoom.direct(3, 9, 3);
		ReflectionTestUtils.setField(direct, "id", 8L);
		given(rooms.findDirectKeyById(8L)).willReturn(Optional.of("3:9"));
		given(rooms.findByIdForUpdate(8L)).willReturn(Optional.of(direct));
		given(members.findByRoomIdAndUserId(8L, 3L)).willReturn(Optional.of(DmRoomMember.join(8, 3, 0, NOW)));
		lenient().when(members.findAllByRoomId(8L))
				.thenReturn(List.of(DmRoomMember.join(8, 3, 0, NOW), DmRoomMember.join(8, 9, 0, NOW)));
		return direct;
	}

	@Test
	void send_to_direct_with_blocked_partner_is_cannot_send() {
		stubDirect();
		given(blocks.existsBetween(3L, 9L)).willReturn(true);

		assertCode(() -> service.send(3, 8, new DmTextSendRequest(CID, "hi")), ErrorCode.DM_CANNOT_SEND);
		verify(messages, never()).save(any());
	}

	@Test
	void send_to_direct_with_withdrawn_partner_is_cannot_send_without_revive() {
		stubDirect();
		User gone = user(9);
		gone.withdraw(NOW);
		given(users.findAllByIdForShare(java.util.Set.of(3L, 9L))).willReturn(List.of(user(3), gone));

		assertCode(() -> service.send(3, 8, new DmTextSendRequest(CID, "hi")), ErrorCode.DM_CANNOT_SEND);
		verify(messages, never()).save(any());
	}

	@Test
	void send_to_direct_share_locks_both_users_before_room_and_save() {
		stubDirect();

		service.send(3, 8, new DmTextSendRequest(CID, "hi"));

		InOrder order = inOrder(users, rooms, messages);
		order.verify(users).findAllByIdForShare(java.util.Set.of(3L, 9L));
		order.verify(rooms).findByIdForUpdate(8L);
		order.verify(messages).save(any(DmMessage.class));
	}

	@Test
	void send_to_room_not_member_is_404() {
		given(members.findByRoomIdAndUserId(7L, 4L)).willReturn(Optional.empty());
		DmRoomMember left = DmRoomMember.join(7, 5, 0, NOW);
		left.leave(0, NOW);
		given(members.findByRoomIdAndUserId(7L, 5L)).willReturn(Optional.of(left));

		assertCode(() -> service.send(4, 7, new DmTextSendRequest(CID, "hi")), ErrorCode.COMMON_NOT_FOUND);
		assertCode(() -> service.send(5, 7, new DmTextSendRequest(CID, "hi")), ErrorCode.COMMON_NOT_FOUND);
		verify(messages, never()).save(any());
	}

	private static com.theclimbingnight.dm.entity.DmMedia photo() {
		return com.theclimbingnight.dm.entity.DmMedia.start(7, 3, CID, "uploads/x.jpg", "dm/x/l.webp", "dm/x/s.webp",
				10L);
	}

	@Test
	void 사진을_시작한_clientMessageId로_글을_보내면_400이고_저장하지_않는다() {
		// given
		given(medias.findByUploaderIdAndClientMessageId(3L, CID)).willReturn(Optional.of(photo()));

		// when / then
		assertCode(() -> service.send(3, 7, new DmTextSendRequest(CID, "hi")), ErrorCode.COMMON_VALIDATION_FAILED);
		verify(limiter, never()).acquire(anyLong());
		verify(messages, never()).save(any(DmMessage.class));
	}

	@Test
	void 잠그는_사이_같은_값으로_사진이_시작됐으면_글은_400이고_저장하지_않는다() {
		// given
		given(medias.findByUploaderIdAndClientMessageId(3L, CID)).willReturn(Optional.empty(),
				Optional.of(photo()));

		// when / then
		assertCode(() -> service.send(3, 7, new DmTextSendRequest(CID, "hi")), ErrorCode.COMMON_VALIDATION_FAILED);
		verify(rooms).findByIdForUpdate(7L);
		verify(messages, never()).save(any(DmMessage.class));
	}

	@Test
	void delete_marks_deleted_keeps_body_and_publishes_updated() {
		DmMessage message = stored(55, 7, 3, "비밀");
		given(messages.findByIdForUpdate(55L)).willReturn(Optional.of(message));

		service.delete(3, 55);

		assertThat(message.isDeleted()).isTrue();
		assertThat(message.getBody()).isEqualTo("비밀");
		verify(events).publishEvent(new DmMessageUpdatedEvent(7L, 55L));
		verify(cleanup).dropIfDeletedAndUnreported(message);
		DmMessageResponse mapped = new DmMessageMapper(users, avatars,
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class)).toResponses(List.of(message), 3L).get(0);
		assertThat(mapped.status()).isEqualTo("DELETED");
		assertThat(mapped.body()).isNull();
	}

	@Test
	void delete_others_message_is_403() {
		given(messages.findByIdForUpdate(55L)).willReturn(Optional.of(stored(55, 7, 9, "x")));
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.of(DmRoomMember.join(7, 3, 0, NOW)));

		assertCode(() -> service.delete(3, 55), ErrorCode.AUTH_FORBIDDEN);
	}

	@Test
	void delete_by_non_member_is_404() {
		given(messages.findByIdForUpdate(55L)).willReturn(Optional.of(stored(55, 7, 9, "x")));
		given(members.findByRoomIdAndUserId(7L, 4L)).willReturn(Optional.empty());

		assertCode(() -> service.delete(4, 55), ErrorCode.COMMON_NOT_FOUND);
		given(messages.findByIdForUpdate(56L)).willReturn(Optional.empty());
		assertCode(() -> service.delete(3, 56), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void delete_system_message_is_403() {
		DmMessage system = DmMessage.system(7, DmSystemKind.CREATED, 3L, List.of(9L), null);
		ReflectionTestUtils.setField(system, "id", 56L);
		given(messages.findByIdForUpdate(56L)).willReturn(Optional.of(system));

		assertCode(() -> service.delete(3, 56), ErrorCode.AUTH_FORBIDDEN);
	}

	@Test
	void delete_twice_is_noop() {
		DmMessage message = stored(55, 7, 3, "x");
		message.delete(NOW.minusSeconds(60));
		given(messages.findByIdForUpdate(55L)).willReturn(Optional.of(message));

		service.delete(3, 55);

		assertThat(message.getDeletedAt()).isEqualTo(NOW.minusSeconds(60));
		verify(events, never()).publishEvent(any(Object.class));
	}
}
