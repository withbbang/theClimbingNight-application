package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import com.theclimbingnight.user.service.UserWithdrawnEvent;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmWithdrawalListenerTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final long ME = 5;

	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageWriter writer;
	@Mock ApplicationEventPublisher events;

	private DmWithdrawalListener listener;

	@BeforeEach
	void setUp() {
		listener = new DmWithdrawalListener(rooms, members, writer, events, Clock.fixed(NOW, ZoneOffset.UTC));
	}

	private DmRoom group(long id, long lastMessageId) {
		DmRoom room = DmRoom.group("모임", 1);
		ReflectionTestUtils.setField(room, "id", id);
		room.recordMessage(lastMessageId, NOW);
		return room;
	}

	private DmRoom direct(long id, long lastMessageId) {
		DmRoom room = DmRoom.direct(ME, 9, ME);
		ReflectionTestUtils.setField(room, "id", id);
		room.recordMessage(lastMessageId, NOW);
		return room;
	}

	private DmRoomMember stub(DmRoom room) {
		DmRoomMember member = DmRoomMember.join(room.getId(), ME, 0, NOW);
		given(rooms.findByIdForUpdate(room.getId())).willReturn(Optional.of(room));
		given(members.findByRoomIdAndUserId(room.getId(), ME)).willReturn(Optional.of(member));
		return member;
	}

	@Test
	void leaves_all_rooms_in_room_id_order() {
		DmRoom r3 = group(3, 30);
		DmRoom r7 = direct(7, 70);
		given(members.findActiveRoomIdsByUserId(ME)).willReturn(List.of(7L, 3L));
		DmRoomMember m3 = stub(r3);
		DmRoomMember m7 = stub(r7);

		listener.on(new UserWithdrawnEvent(ME));

		InOrder order = inOrder(rooms);
		order.verify(rooms).findByIdForUpdate(3L);
		order.verify(rooms).findByIdForUpdate(7L);
		assertThat(m3.isActive()).isFalse();
		assertThat(m7.isActive()).isFalse();
		verify(events).publishEvent(new DmRoomUpdatedEvent(3, Set.of(ME)));
		verify(events).publishEvent(new DmRoomUpdatedEvent(7, Set.of(ME)));
	}

	@Test
	void group_gets_left_system_message_direct_does_not() {
		DmRoom g = group(3, 30);
		DmRoom d = direct(7, 70);
		given(members.findActiveRoomIdsByUserId(ME)).willReturn(List.of(3L, 7L));
		DmRoomMember gm = stub(g);
		DmRoomMember dm = stub(d);

		listener.on(new UserWithdrawnEvent(ME));

		ArgumentCaptor<DmMessage> captor = ArgumentCaptor.forClass(DmMessage.class);
		verify(writer).append(any(DmRoom.class), captor.capture());
		DmMessage left = captor.getValue();
		assertThat(left.getRoomId()).isEqualTo(3L);
		assertThat(left.getSenderId()).isNull();
		assertThat(left.getSystemPayload().kind()).isEqualTo(DmSystemKind.LEFT);
		assertThat(left.getSystemPayload().actorId()).isEqualTo(ME);
		assertThat(gm.getLeftMessageId()).isEqualTo(30L);
		assertThat(dm.getLeftMessageId()).isEqualTo(70L);
		assertThat(dm.getVisibleFromMessageId()).isEqualTo(70L);
		assertThat(dm.getLastReadMessageId()).isEqualTo(70L);
	}

	@Test
	void already_left_rooms_are_skipped() {
		DmRoom g = group(3, 30);
		given(members.findActiveRoomIdsByUserId(ME)).willReturn(List.of(3L));
		DmRoomMember gm = stub(g);
		gm.leave(10, NOW);

		listener.on(new UserWithdrawnEvent(ME));

		verify(writer, never()).append(any(), any());
		verify(events, never()).publishEvent(any(Object.class));
		assertThat(gm.getLeftMessageId()).isEqualTo(10L);
	}

	@Test
	void no_rooms_does_nothing() {
		given(members.findActiveRoomIdsByUserId(ME)).willReturn(List.of());

		listener.on(new UserWithdrawnEvent(ME));

		verify(rooms, never()).findByIdForUpdate(org.mockito.ArgumentMatchers.anyLong());
	}
}
