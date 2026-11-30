package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmReadServiceTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");

	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock ApplicationEventPublisher events;

	private DmReadService service;
	private DmRoomMember member;

	@BeforeEach
	void setUp() {
		service = new DmReadService(rooms, members, new DmAccess(rooms, members), events);
		member = DmRoomMember.join(7, 3, 10, NOW);
		given(members.findByRoomIdAndUserId(7L, 3L)).willReturn(Optional.of(member));
		DmRoom room = DmRoom.group("방", 3);
		ReflectionTestUtils.setField(room, "id", 7L);
		room.recordMessage(50, NOW);
		given(rooms.findById(7L)).willReturn(Optional.of(room));
	}

	@Test
	void read_only_moves_forward_and_publishes_once() {
		given(members.advanceLastRead(7L, 3L, 30L)).willReturn(1, 0);
		given(members.advanceLastRead(7L, 3L, 20L)).willReturn(0);

		service.read(3, 7, 30);
		service.read(3, 7, 20);
		service.read(3, 7, 30);

		verify(events, org.mockito.Mockito.times(1)).publishEvent(new DmRoomReadEvent(7L, 3L, 30L));
	}

	@Test
	void read_outside_range_is_400() {
		for (long bad : new long[] {10, 5, 51}) {
			assertThatThrownBy(() -> service.read(3, 7, bad)).isInstanceOfSatisfying(BusinessException.class,
					e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED));
		}
		verify(events, never()).publishEvent(org.mockito.ArgumentMatchers.any(Object.class));
	}
}
