package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmInviteRequest;
import com.theclimbingnight.dm.dto.DmRenameRequest;
import com.theclimbingnight.dm.dto.DmRoomResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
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
import java.util.Set;
import java.util.stream.LongStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmRoomMembershipTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final long ROOM_ID = 7L;

	@Mock UserRepository users;
	@Mock UserBlockRepository blocks;
	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageWriter writer;
	@Mock UserAvatars avatars;
	@Mock DmAccess access;
	@Mock ApplicationEventPublisher events;

	private DmRoomCommandService service;
	private DmRoom group;
	private List<DmRoomMember> rows;

	@BeforeEach
	void setUp() {
		service = new DmRoomCommandService(users, blocks, rooms, members, writer, new DmRoomResponder(users, avatars),
				access, events, Clock.fixed(NOW, ZoneOffset.UTC));
		group = DmRoom.group("암장 모임", 1);
		ReflectionTestUtils.setField(group, "id", ROOM_ID);
		group.recordMessage(50, NOW);
		rows = new ArrayList<>(List.of(DmRoomMember.join(ROOM_ID, 1, 0, NOW), DmRoomMember.join(ROOM_ID, 2, 0, NOW)));
		lenient().when(access.lockRoomAsMember(anyLong(), anyLong())).thenReturn(group);
		lenient().when(members.findAllByRoomId(ROOM_ID)).thenAnswer(inv -> rows);
		lenient().when(members.save(any(DmRoomMember.class))).thenAnswer(inv -> inv.getArgument(0));
		lenient().when(users.findAllByIdForShare(anyCollection())).thenAnswer(inv -> {
			List<User> result = new ArrayList<>();
			Iterable<Long> ids = inv.getArgument(0);
			ids.forEach(id -> result.add(user(id)));
			return result;
		});
		lenient().when(writer.append(any(DmRoom.class), any(DmMessage.class))).thenAnswer(inv -> {
			DmRoom r = inv.getArgument(0);
			DmMessage m = inv.getArgument(1);
			ReflectionTestUtils.setField(m, "id", 51L);
			r.recordMessage(51, NOW);
			return m;
		});
		lenient().when(avatars.of(anyCollection())).thenReturn(new HashMap<>());
	}

	private static User user(long id) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		return user;
	}

	private DmRoomMember row(long userId) {
		return rows.stream().filter(m -> m.getUserId() == userId).findFirst().orElseThrow();
	}

	private DmMessage appended() {
		ArgumentCaptor<DmMessage> captor = ArgumentCaptor.forClass(DmMessage.class);
		verify(writer).append(any(DmRoom.class), captor.capture());
		return captor.getValue();
	}

	private static void assertCode(Runnable call, ErrorCode code) {
		assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(code));
	}

	@Test
	void invite_requires_group() {
		DmRoom direct = DmRoom.direct(1, 2, 1);
		ReflectionTestUtils.setField(direct, "id", ROOM_ID);
		given(access.lockRoomAsMember(ROOM_ID, 1)).willReturn(direct);

		assertCode(() -> service.invite(1, ROOM_ID, new DmInviteRequest(List.of(3L))), ErrorCode.DM_NOT_GROUP);
	}

	@Test
	void invite_rejects_blocked_with_inviter_or_withdrawn() {
		given(blocks.existsBetween(1, 3)).willReturn(true);
		assertCode(() -> service.invite(1, ROOM_ID, new DmInviteRequest(List.of(3L))), ErrorCode.DM_CANNOT_INVITE);

		// 탈퇴한 사람이 섞이면 전원 실패
		User gone = user(4);
		gone.withdraw(NOW);
		given(users.findAllByIdForShare(anyCollection())).willReturn(List.of(user(5), gone));
		assertCode(() -> service.invite(1, ROOM_ID, new DmInviteRequest(List.of(5L, 4L))), ErrorCode.DM_CANNOT_INVITE);

		verify(members, never()).save(any(DmRoomMember.class));
		verify(writer, never()).append(any(), any());
	}

	@Test
	void invite_share_locks_users_before_locking_room() {
		service.invite(1, ROOM_ID, new DmInviteRequest(List.of(9L, 3L)));

		org.mockito.InOrder order = org.mockito.Mockito.inOrder(users, access);
		order.verify(users).findAllByIdForShare(java.util.Set.of(3L, 9L));
		order.verify(access).lockRoomAsMember(ROOM_ID, 1);
	}

	@Test
	void invite_allows_user_blocked_by_other_member() {
		// 다른 멤버(2)와의 차단은 보지 않는다. 초대한 사람(1)과만 본다.
		given(blocks.existsBetween(1, 3)).willReturn(false);

		DmRoomResponse response = service.invite(1, ROOM_ID, new DmInviteRequest(List.of(3L)));

		assertThat(response.members()).hasSize(3);
		verify(blocks, never()).existsBetween(2, 3);
	}

	@Test
	void invite_skips_already_active_members_and_caps_at_100() {
		// 이미 활성인 2는 건너뛰고, 아무도 안 남으면 그대로 돌려준다.
		DmRoomResponse unchanged = service.invite(1, ROOM_ID, new DmInviteRequest(List.of(2L, 1L)));
		assertThat(unchanged.members()).hasSize(2);
		verify(writer, never()).append(any(), any());
		verify(events, never()).publishEvent(any(DmRoomUpdatedEvent.class));

		// 98명을 더 채워 100명이 되면 1명 더는 안 된다.
		LongStream.rangeClosed(3, 100).forEach(id -> rows.add(DmRoomMember.join(ROOM_ID, id, 0, NOW)));
		assertThat(rows).hasSize(100);
		assertCode(() -> service.invite(1, ROOM_ID, new DmInviteRequest(List.of(101L))), ErrorCode.DM_ROOM_FULL);

		// 99명이면 1명은 들어온다.
		DmRoomMember leaver = row(100);
		leaver.leave(50, NOW);
		DmRoomResponse ok = service.invite(1, ROOM_ID, new DmInviteRequest(List.of(101L)));
		assertThat(ok.members()).hasSize(100);
	}

	@Test
	void invite_sets_visible_from_to_last_message_then_appends_invited() {
		service.invite(1, ROOM_ID, new DmInviteRequest(List.of(3L, 2L)));

		ArgumentCaptor<DmRoomMember> saved = ArgumentCaptor.forClass(DmRoomMember.class);
		verify(members).save(saved.capture());
		assertThat(saved.getValue().getUserId()).isEqualTo(3L);
		assertThat(saved.getValue().getVisibleFromMessageId()).isEqualTo(50L);
		assertThat(saved.getValue().getLastReadMessageId()).isEqualTo(50L);
		DmMessage message = appended();
		assertThat(saved.getValue().getVisibleFromMessageId()).isLessThan(message.getId());
		assertThat(message.getId()).isEqualTo(51L);
		assertThat(message.getSystemPayload().kind()).isEqualTo(DmSystemKind.INVITED);
		assertThat(message.getSystemPayload().actorId()).isEqualTo(1L);
		assertThat(message.getSystemPayload().targetIds()).containsExactly(3L);
		verify(events).publishEvent(new DmRoomUpdatedEvent(ROOM_ID, Set.of()));
	}

	@Test
	void reinvite_former_member_uses_rejoin() {
		DmRoomMember former = row(2);
		former.leave(30, NOW);

		service.invite(1, ROOM_ID, new DmInviteRequest(List.of(2L)));

		assertThat(former.isActive()).isTrue();
		assertThat(former.getLeftMessageId()).isNull();
		assertThat(former.getVisibleFromMessageId()).isEqualTo(50L);
		assertThat(former.getLastReadMessageId()).isEqualTo(50L);
		verify(members, never()).save(any(DmRoomMember.class));
		assertThat(appended().getSystemPayload().targetIds()).containsExactly(2L);
	}

	@Test
	void leave_group_appends_left_and_records_left_message_id() {
		given(access.activeMember(ROOM_ID, 2)).willReturn(row(2));

		service.leave(2, ROOM_ID);

		assertThat(row(2).isActive()).isFalse();
		assertThat(row(2).getLeftMessageId()).isEqualTo(50L);
		assertThat(row(2).getVisibleFromMessageId()).isZero();
		DmMessage message = appended();
		assertThat(row(2).getLeftMessageId()).isLessThan(message.getId());
		assertThat(message.getSystemPayload().kind()).isEqualTo(DmSystemKind.LEFT);
		assertThat(message.getSystemPayload().actorId()).isEqualTo(2L);
		verify(events).publishEvent(new DmRoomUpdatedEvent(ROOM_ID, Set.of(2L)));
	}

	@Test
	void leave_direct_resets_visible_from_without_system_message() {
		DmRoom direct = DmRoom.direct(1, 2, 1);
		ReflectionTestUtils.setField(direct, "id", ROOM_ID);
		direct.recordMessage(50, NOW);
		given(access.lockRoomAsMember(ROOM_ID, 2)).willReturn(direct);
		given(access.activeMember(ROOM_ID, 2)).willReturn(row(2));

		service.leave(2, ROOM_ID);

		assertThat(row(2).isActive()).isFalse();
		assertThat(row(2).getLeftMessageId()).isEqualTo(50L);
		assertThat(row(2).getVisibleFromMessageId()).isEqualTo(50L);
		assertThat(row(2).getLastReadMessageId()).isEqualTo(50L);
		assertThat(direct.getLastMessageId()).isEqualTo(50L);
		verify(writer, never()).append(any(), any());
		verify(events).publishEvent(new DmRoomUpdatedEvent(ROOM_ID, Set.of(2L)));
	}

	@Test
	void rename_strips_and_appends_renamed() {
		given(access.activeMember(ROOM_ID, 1)).willReturn(row(1));

		DmRoomResponse response = service.rename(1, ROOM_ID, new DmRenameRequest("  새 이름 "));

		assertThat(response.title()).isEqualTo("새 이름");
		assertThat(group.getTitle()).isEqualTo("새 이름");
		DmMessage message = appended();
		assertThat(message.getSystemPayload().kind()).isEqualTo(DmSystemKind.RENAMED);
		assertThat(message.getSystemPayload().title()).isEqualTo("새 이름");
		verify(events).publishEvent(new DmRoomUpdatedEvent(ROOM_ID, Set.of()));
	}

	@Test
	void rename_blank_clears_title_and_same_title_is_noop() {
		given(access.activeMember(ROOM_ID, 1)).willReturn(row(1));

		DmRoomResponse cleared = service.rename(1, ROOM_ID, new DmRenameRequest("   "));

		assertThat(cleared.title()).isNull();
		assertThat(appended().getSystemPayload().title()).isNull();

		// 이미 이름이 없으니 다시 비워도 메시지·이벤트가 더 생기지 않는다.
		service.rename(1, ROOM_ID, new DmRenameRequest(null));
		verify(writer).append(any(), any());
		verify(events).publishEvent(any(DmRoomUpdatedEvent.class));
	}

	@Test
	void rename_direct_is_not_group() {
		DmRoom direct = DmRoom.direct(1, 2, 1);
		ReflectionTestUtils.setField(direct, "id", ROOM_ID);
		given(access.lockRoomAsMember(ROOM_ID, 1)).willReturn(direct);

		assertCode(() -> service.rename(1, ROOM_ID, new DmRenameRequest("x")), ErrorCode.DM_NOT_GROUP);
	}

	@Test
	void mute_updates_only_muted_column_and_404_when_not_active() {
		given(members.updateMuted(ROOM_ID, 1, true)).willReturn(1);
		given(members.updateMuted(ROOM_ID, 9, true)).willReturn(0);

		service.setMuted(1, ROOM_ID, true);

		verify(members).updateMuted(ROOM_ID, 1, true);
		assertCode(() -> service.setMuted(9, ROOM_ID, true), ErrorCode.COMMON_NOT_FOUND);
		verify(events, never()).publishEvent(any(DmRoomUpdatedEvent.class));
	}
}
