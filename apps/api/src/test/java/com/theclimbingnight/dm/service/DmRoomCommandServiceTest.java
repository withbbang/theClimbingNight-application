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
import com.theclimbingnight.dm.dto.DmGroupCreateRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Optional;
import java.util.stream.LongStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmRoomCommandServiceTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");

	@Mock UserRepository users;
	@Mock UserBlockRepository blocks;
	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageWriter writer;
	@Mock UserAvatars avatars;
	@Mock DmAccess access;
	@Mock org.springframework.context.ApplicationEventPublisher events;

	private DmRoomCommandService service;

	@BeforeEach
	void setUp() {
		service = new DmRoomCommandService(users, blocks, rooms, members, writer,
				new DmRoomResponder(users, avatars), access, events,
				Clock.fixed(NOW, ZoneOffset.UTC));
		lenient().when(users.findByIdForUpdate(anyLong())).thenAnswer(inv -> Optional.of(user(inv.getArgument(0))));
		lenient().when(users.findAllByIdForShare(anyCollection())).thenAnswer(inv -> {
			Collection<Long> ids = inv.getArgument(0);
			return ids.stream().sorted().map(DmRoomCommandServiceTest::user).toList();
		});
		lenient().when(users.findAllById(anyCollection())).thenAnswer(inv -> {
			Iterable<Long> ids = inv.getArgument(0);
			List<User> result = new ArrayList<>();
			ids.forEach(id -> result.add(user(id)));
			return result;
		});
		lenient().when(avatars.of(anyCollection())).thenReturn(new HashMap<>());
		lenient().when(rooms.save(any(DmRoom.class))).thenAnswer(inv -> {
			DmRoom r = inv.getArgument(0);
			ReflectionTestUtils.setField(r, "id", 7L);
			return r;
		});
		lenient().when(members.save(any(DmRoomMember.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	private static User user(long id) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		return user;
	}

	private static User withdrawn(long id) {
		User user = user(id);
		user.withdraw(NOW);
		return user;
	}

	@Test
	void open_direct_creates_once_and_returns_existing() {
		// given
		DmRoom[] stored = new DmRoom[1];
		given(rooms.findByDirectKey("3:9")).willAnswer(inv -> Optional.ofNullable(stored[0]));
		given(rooms.save(any(DmRoom.class))).willAnswer(inv -> {
			DmRoom r = inv.getArgument(0);
			ReflectionTestUtils.setField(r, "id", 7L);
			stored[0] = r;
			return r;
		});
		DmRoomMember mine = DmRoomMember.join(7, 3, 0, NOW);
		DmRoomMember theirs = DmRoomMember.join(7, 9, 0, NOW);
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.of(mine));
		given(members.findAllByRoomId(7L)).willReturn(List.of(mine, theirs));

		// when
		DmRoomCommandService.OpenResult first = service.openDirect(3, 9);
		DmRoomCommandService.OpenResult second = service.openDirect(3, 9);

		// then
		assertThat(first.created()).isTrue();
		assertThat(second.created()).isFalse();
		assertThat(second.room().id()).isEqualTo(first.room().id());
		assertThat(first.room().type()).isEqualTo("DIRECT");
		assertThat(first.room().title()).isNull();
	}

	@Test
	void open_direct_locks_users_in_id_order() {
		// given
		given(rooms.findByDirectKey("3:9")).willReturn(Optional.empty());

		// when
		service.openDirect(9, 3);

		// then
		InOrder order = inOrder(users);
		order.verify(users).findByIdForUpdate(3L);
		order.verify(users).findByIdForUpdate(9L);
	}

	@Test
	void open_direct_rejects_self_blocked_withdrawn() {
		// self
		assertThatThrownBy(() -> service.openDirect(3, 3)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED));

		// blocked (either direction is covered by existsBetween)
		given(blocks.existsBetween(3L, 9L)).willReturn(true);
		assertThatThrownBy(() -> service.openDirect(3, 9)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_CANNOT_SEND));

		// withdrawn
		given(users.findByIdForUpdate(5L)).willReturn(Optional.of(withdrawn(5)));
		assertThatThrownBy(() -> service.openDirect(3, 5)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_CANNOT_SEND));
		verify(rooms, never()).save(any());
	}

	@Test
	void open_direct_after_leaving_revives_without_history() {
		// given
		DmRoom room = DmRoom.direct(3, 9, 3);
		ReflectionTestUtils.setField(room, "id", 7L);
		DmRoomMember mine = DmRoomMember.join(7, 3, 30, NOW);
		mine.leave(40, NOW);
		DmRoomMember theirs = DmRoomMember.join(7, 9, 0, NOW);
		given(rooms.findByDirectKey("3:9")).willReturn(Optional.of(room));
		given(rooms.findByIdForUpdate(7L)).willReturn(Optional.of(room));
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.of(mine));
		given(members.findAllByRoomId(7L)).willReturn(List.of(mine, theirs));

		// when
		DmRoomCommandService.OpenResult result = service.openDirect(3, 9);

		// then
		assertThat(result.created()).isFalse();
		assertThat(mine.getLeftAt()).isNull();
		assertThat(mine.getVisibleFromMessageId()).isEqualTo(30);
		assertThat(result.room().members()).hasSize(2);
	}

	@Test
	void create_group_validates_size() {
		// 1명
		assertThatThrownBy(() -> service.createGroup(1, new DmGroupCreateRequest(null, List.of(2L))))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_GROUP_TOO_SMALL));
		// 중복·나 포함은 한 번만(또는 0번) 센다 -> 실제 1명
		assertThatThrownBy(() -> service.createGroup(1, new DmGroupCreateRequest(null, List.of(2L, 2L, 1L))))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_GROUP_TOO_SMALL));
		// 100명
		List<Long> hundred = LongStream.rangeClosed(2, 101).boxed().toList();
		assertThatThrownBy(() -> service.createGroup(1, new DmGroupCreateRequest(null, hundred)))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_ROOM_FULL));
		// 99명은 통과
		List<Long> ninetyNine = LongStream.rangeClosed(2, 100).boxed().toList();
		given(rooms.findByIdForUpdate(7L)).willAnswer(inv -> Optional.of(roomWithId()));
		assertThat(service.createGroup(1, new DmGroupCreateRequest(null, ninetyNine))).isNotNull();
		// 중복 ID는 한 번만
		assertThat(service.createGroup(1, new DmGroupCreateRequest(null, List.of(2L, 2L, 3L)))).isNotNull();
	}

	private DmRoom roomWithId() {
		DmRoom room = DmRoom.group(null, 1);
		ReflectionTestUtils.setField(room, "id", 7L);
		return room;
	}

	@Test
	void create_group_rejects_blocked_or_withdrawn_member() {
		// blocked
		lenient().when(blocks.existsBetween(1L, 3L)).thenReturn(true);
		assertThatThrownBy(() -> service.createGroup(1, new DmGroupCreateRequest(null, List.of(2L, 3L))))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_CANNOT_INVITE));

		// withdrawn
		given(users.findAllByIdForShare(anyCollection())).willReturn(List.of(user(1), user(2), withdrawn(4)));
		assertThatThrownBy(() -> service.createGroup(1, new DmGroupCreateRequest(null, List.of(2L, 4L))))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_CANNOT_INVITE));
		verify(rooms, never()).save(any());
	}

	@Test
	void create_group_appends_created_system_message() {
		// given
		given(rooms.findByIdForUpdate(7L)).willAnswer(inv -> Optional.of(roomWithId()));

		// when
		DmRoomResponse response = service.createGroup(1, new DmGroupCreateRequest("  암장팟  ", List.of(3L, 2L)));

		// then
		ArgumentCaptor<DmMessage> captor = ArgumentCaptor.forClass(DmMessage.class);
		verify(writer).append(any(DmRoom.class), captor.capture());
		DmMessage message = captor.getValue();
		assertThat(message.getSystemPayload().kind()).isEqualTo(DmSystemKind.CREATED);
		assertThat(message.getSystemPayload().actorId()).isEqualTo(1L);
		assertThat(message.getSystemPayload().targetIds()).containsExactly(3L, 2L);
		assertThat(response.type()).isEqualTo("GROUP");
		verify(members, org.mockito.Mockito.times(3)).save(any(DmRoomMember.class));
		verify(rooms).findByIdForUpdate(7L);
	}
}
