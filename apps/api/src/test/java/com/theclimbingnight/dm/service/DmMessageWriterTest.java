package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmMessageWriterTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");

	@Mock DmMessageRepository messages;
	@Mock DmRoomMemberRepository members;
	@Mock ApplicationEventPublisher events;

	private DmMessageWriter writer;

	@BeforeEach
	void setUp() {
		writer = new DmMessageWriter(messages, members, events, Clock.fixed(NOW, ZoneOffset.UTC));
		given(messages.save(any(DmMessage.class))).willAnswer(inv -> {
			DmMessage m = inv.getArgument(0);
			ReflectionTestUtils.setField(m, "id", 50L);
			return m;
		});
	}

	private DmRoom room(DmRoom room) {
		ReflectionTestUtils.setField(room, "id", 7L);
		return room;
	}

	@Test
	void append_records_room_and_marks_sender_read() {
		// given
		DmRoom room = room(DmRoom.direct(3, 9, 3));
		DmRoomMember sender = DmRoomMember.join(7, 3, 0, NOW);
		DmRoomMember other = DmRoomMember.join(7, 9, 0, NOW);
		given(members.findAllByRoomId(7L)).willReturn(List.of(sender, other));

		// when
		DmMessage saved = writer.append(room, DmMessage.text(7, 3, "안녕", "c"));

		// then
		assertThat(saved.getId()).isEqualTo(50L);
		assertThat(room.getLastMessageId()).isEqualTo(50L);
		assertThat(room.getLastMessageAt()).isEqualTo(NOW);
		assertThat(sender.getLastReadMessageId()).isEqualTo(50L);
		assertThat(other.getLastReadMessageId()).isZero();
	}

	@Test
	void append_revives_left_direct_member_keeping_visible_from() {
		// given
		DmRoom room = room(DmRoom.direct(3, 9, 3));
		DmRoomMember sender = DmRoomMember.join(7, 3, 0, NOW);
		DmRoomMember left = DmRoomMember.join(7, 9, 30, NOW);
		left.leave(40, NOW);
		given(members.findAllByRoomId(7L)).willReturn(List.of(sender, left));

		// when
		writer.append(room, DmMessage.text(7, 3, "안녕", "c"));

		// then
		assertThat(left.getVisibleFromMessageId()).isEqualTo(30);
		assertThat(left.getLeftAt()).isNull();
		assertThat(left.getLeftMessageId()).isNull();
	}

	@Test
	void append_publishes_created_event() {
		// given
		DmRoom room = room(DmRoom.group("t", 3));
		given(members.findAllByRoomId(7L)).willReturn(List.of(DmRoomMember.join(7, 3, 0, NOW)));

		// when
		writer.append(room, DmMessage.text(7, 3, "안녕", "c"));

		// then
		verify(events).publishEvent(new DmMessageCreatedEvent(7L, 50L));
	}
}
