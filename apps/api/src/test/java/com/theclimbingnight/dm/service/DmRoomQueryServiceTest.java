package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.DmCursor;
import com.theclimbingnight.dm.dto.DmRoomSummaryResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmUnreadCount;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmRoomQueryServiceTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final String CID = "123e4567-e89b-12d3-a456-426614174000";

	@Mock UserRepository users;
	@Mock UserBlockRepository blocks;
	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageRepository messages;
	@Mock UserAvatars avatars;

	private DmRoomQueryService service;

	@BeforeEach
	void setUp() {
		service = new DmRoomQueryService(rooms, members, messages, blocks, users, avatars,
				new DmAccess(rooms, members), new DmMessageMapper(users, avatars,
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class)),
				new DmRoomResponder(users, avatars));
		lenient().when(users.findAllById(anyCollection())).thenAnswer(inv -> {
			Iterable<Long> ids = inv.getArgument(0);
			List<User> result = new ArrayList<>();
			ids.forEach(id -> result.add(user(id)));
			return result;
		});
		lenient().when(avatars.of(anyCollection())).thenReturn(new HashMap<>());
		lenient().when(blocks.findAllByBlockerIdOrderByCreatedAtDesc(3L)).thenReturn(List.of());
		lenient().when(messages.countUnreadByRoom(anyLong(), anyCollection(), anyCollection())).thenReturn(List.of());
	}

	private static User user(long id) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		return user;
	}

	private static DmRoom room(long id, DmRoom room, long lastMessageId) {
		ReflectionTestUtils.setField(room, "id", id);
		room.recordMessage(lastMessageId, NOW);
		return room;
	}

	private static DmMessage text(long id, long roomId, long senderId) {
		DmMessage m = DmMessage.text(roomId, senderId, "본문" + id, CID);
		ReflectionTestUtils.setField(m, "id", id);
		ReflectionTestUtils.setField(m, "createdAt", NOW);
		return m;
	}

	private void listed(DmRoom... found) {
		given(rooms.findListedRooms(eq(3L), anyLong(), anyCollection(), any(Pageable.class)))
				.willReturn(List.of(found));
		List<DmRoomMember> all = new ArrayList<>();
		for (DmRoom r : found) {
			all.add(DmRoomMember.join(r.getId(), 3, 0, NOW));
			all.add(DmRoomMember.join(r.getId(), 4, 0, NOW));
		}
		lenient().when(members.findAllByRoomIdIn(anyCollection())).thenReturn(all);
		lenient().when(members.findAllByUserIdAndRoomIdIn(eq(3L), anyCollection()))
				.thenReturn(all.stream().filter(m -> m.getUserId() == 3).toList());
	}

	@Test
	void list_hides_rooms_without_visible_messages() {
		DmRoom shown = room(7, DmRoom.direct(3, 4, 3), 20);
		listed(shown);
		given(messages.findAllById(anyCollection())).willReturn(List.of(text(20, 7, 4)));

		CursorResponse<DmRoomSummaryResponse> page = service.list(3, null, 20);

		assertThat(page.items()).extracting(DmRoomSummaryResponse::id).containsExactly(7L);
		// 메시지 없는 방, 나간 뒤 새 글이 없는 방은 저장소 조건(last_message_id > visibleFrom)이 거른다
		ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
		verify(rooms).findListedRooms(eq(3L), eq(Long.MAX_VALUE), anyCollection(), captor.capture());
		assertThat(captor.getValue().getPageSize()).isEqualTo(21);
	}

	@Test
	void list_hides_direct_room_with_user_i_blocked_but_not_with_user_who_blocked_me() {
		given(blocks.findAllByBlockerIdOrderByCreatedAtDesc(3L)).willReturn(List.of(UserBlock.of(3, 9, NOW)));
		given(rooms.findListedRooms(eq(3L), anyLong(), anyCollection(), any(Pageable.class)))
				.willReturn(List.of());

		service.list(3, null, 20);

		// 내가 차단한 사람(9)의 1:1 키만 제외 목록에 들어간다. 나를 차단한 사람은 목록에 영향이 없다.
		@SuppressWarnings("unchecked")
		ArgumentCaptor<java.util.Collection<String>> keys = ArgumentCaptor.forClass(java.util.Collection.class);
		verify(rooms).findListedRooms(eq(3L), anyLong(), keys.capture(), any(Pageable.class));
		assertThat(keys.getValue()).containsExactly("3:9");
	}

	@Test
	void list_uses_sentinel_when_nothing_blocked() {
		given(rooms.findListedRooms(eq(3L), anyLong(), anyCollection(), any(Pageable.class)))
				.willReturn(List.of());

		service.list(3, null, 20);

		@SuppressWarnings("unchecked")
		ArgumentCaptor<java.util.Collection<String>> keys = ArgumentCaptor.forClass(java.util.Collection.class);
		verify(rooms).findListedRooms(eq(3L), anyLong(), keys.capture(), any(Pageable.class));
		assertThat(keys.getValue()).isNotEmpty();
	}

	@Test
	void last_message_preview_hides_deleted_body() {
		DmRoom shown = room(7, DmRoom.direct(3, 4, 3), 20);
		listed(shown);
		DmMessage deleted = text(20, 7, 4);
		deleted.delete(NOW);
		given(messages.findAllById(anyCollection())).willReturn(List.of(deleted));

		DmRoomSummaryResponse summary = service.list(3, null, 20).items().get(0);

		assertThat(summary.lastMessage().body()).isNull();
		assertThat(summary.lastMessage().status()).isEqualTo("DELETED");
		assertThat(summary.members()).extracting(m -> m.id()).containsExactly(4L);
		assertThat(summary.memberCount()).isEqualTo(2);
		assertThat(summary.type()).isEqualTo("DIRECT");
	}

	@Test
	void next_cursor_is_last_room_message_id_when_more() {
		DmRoom a = room(7, DmRoom.direct(3, 4, 3), 20);
		DmRoom b = room(8, DmRoom.group("팟", 3), 15);
		listed(a, b);
		given(messages.findAllById(anyCollection())).willReturn(List.of(text(20, 7, 4)));

		CursorResponse<DmRoomSummaryResponse> page = service.list(3, DmCursor.encode(99), 1);

		assertThat(page.items()).extracting(DmRoomSummaryResponse::id).containsExactly(7L);
		assertThat(DmCursor.decode(page.nextCursor())).contains(20L);
	}

	private static DmUnreadCount unread(long roomId, long count) {
		return new DmUnreadCount() {
			public long getRoomId() {
				return roomId;
			}

			public long getCount() {
				return count;
			}
		};
	}

	@Test
	void list_fills_unread_per_room_with_one_query() {
		DmRoom a = room(7, DmRoom.direct(3, 4, 3), 20);
		DmRoom b = room(8, DmRoom.group("팟", 3), 15);
		listed(a, b);
		given(messages.findAllById(anyCollection())).willReturn(List.of(text(20, 7, 4), text(15, 8, 4)));
		given(messages.countUnreadByRoom(eq(3L), anyCollection(), anyCollection()))
				.willReturn(List.of(unread(7, 150)));

		List<DmRoomSummaryResponse> items = service.list(3, null, 20).items();

		assertThat(items).extracting(DmRoomSummaryResponse::unreadCount).containsExactly(100, 0);
		verify(messages, times(1)).countUnreadByRoom(anyLong(), anyCollection(), anyCollection());
	}

	@Test
	void unread_total_sums_listed_rooms() {
		DmRoom a = room(7, DmRoom.direct(3, 4, 3), 20);
		DmRoom b = room(8, DmRoom.group("팟", 3), 15);
		listed(a, b);
		given(messages.countUnreadByRoom(eq(3L), anyCollection(), anyCollection()))
				.willReturn(List.of(unread(7, 150), unread(8, 5)));

		assertThat(service.unreadCount(3).count()).isEqualTo(105);
	}

	@Test
	void get_room_non_member_is_404() {
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.empty());

		assertThatThrownBy(() -> service.get(3, 7)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND));
	}

	private DmRoomMember left(long roomId, long userId) {
		DmRoomMember member = DmRoomMember.join(roomId, userId, 0, NOW);
		member.leave(20, NOW);
		return member;
	}

	@Test
	void direct_list_keeps_partner_who_left() {
		DmRoom direct = room(7, DmRoom.direct(3, 4, 3), 20);
		given(rooms.findListedRooms(eq(3L), anyLong(), anyCollection(), any(Pageable.class)))
				.willReturn(List.of(direct));
		given(members.findAllByRoomIdIn(anyCollection()))
				.willReturn(List.of(DmRoomMember.join(7, 3, 0, NOW), left(7, 4)));
		given(messages.findAllById(anyCollection())).willReturn(List.of(text(20, 7, 3)));

		DmRoomSummaryResponse summary = service.list(3, null, 20).items().get(0);

		assertThat(summary.members()).extracting(m -> m.id()).containsExactly(4L);
		assertThat(summary.members().get(0).nickname()).isEqualTo("u4");
		assertThat(summary.memberCount()).isEqualTo(1);
	}

	@Test
	void direct_detail_keeps_withdrawn_partner_inactive() {
		DmRoom direct = room(7, DmRoom.direct(3, 4, 3), 20);
		User withdrawn = user(4);
		withdrawn.withdraw(NOW);
		lenient().when(users.findAllById(anyCollection())).thenReturn(List.of(user(3), withdrawn));
		DmRoomMember mine = DmRoomMember.join(7, 3, 0, NOW);
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.of(mine));
		given(rooms.findById(7L)).willReturn(Optional.of(direct));
		given(members.findAllByRoomId(7L)).willReturn(List.of(mine, left(7, 4)));

		var response = service.get(3, 7);

		assertThat(response.members()).hasSize(2);
		var partner = response.members().stream().filter(m -> m.id() == 4L).findFirst().orElseThrow();
		assertThat(partner.active()).isFalse();
		assertThat(partner.nickname()).isNull();
		assertThat(partner.avatarUrl()).isNull();
		assertThat(response.members().stream().filter(m -> m.id() == 3L).findFirst().orElseThrow().active())
				.isTrue();
	}

	@Test
	void group_detail_lists_active_only() {
		DmRoom group = room(8, DmRoom.group("팟", 3), 15);
		DmRoomMember mine = DmRoomMember.join(8, 3, 0, NOW);
		given(members.findByRoomIdAndUserId(8L, 3L)).willReturn(Optional.of(mine));
		given(rooms.findById(8L)).willReturn(Optional.of(group));
		given(members.findAllByRoomId(8L)).willReturn(List.of(mine, DmRoomMember.join(8, 5, 0, NOW), left(8, 4)));

		var response = service.get(3, 8);

		assertThat(response.members()).extracting(m -> m.id()).containsExactlyInAnyOrder(3L, 5L);
		assertThat(response.members()).allMatch(m -> m.active());
	}
}
