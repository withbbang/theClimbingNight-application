package com.theclimbingnight.dm.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class DmEntityTest {

	private static final Instant T0 = Instant.parse("2026-11-30T12:00:00Z");

	@Test
	void direct_key_is_ordered() {
		assertThat(DmRoom.direct(9, 3, 9).getDirectKey()).isEqualTo("3:9");
	}

	@Test
	void markRead_only_moves_forward() {
		DmRoomMember member = DmRoomMember.join(1, 2, 10, T0);

		assertThat(member.markRead(5)).isFalse();
		assertThat(member.getLastReadMessageId()).isEqualTo(10);
		assertThat(member.markRead(12)).isTrue();
		assertThat(member.getLastReadMessageId()).isEqualTo(12);
	}

	@Test
	void rejoin_resets_boundaries() {
		DmRoomMember member = DmRoomMember.join(1, 2, 0, T0);
		member.leave(30, T0);
		assertThat(member.isActive()).isFalse();

		member.rejoin(40);

		assertThat(member.getLeftAt()).isNull();
		assertThat(member.getLeftMessageId()).isNull();
		assertThat(member.getVisibleFromMessageId()).isEqualTo(40);
		assertThat(member.getLastReadMessageId()).isEqualTo(40);
	}

	@Test
	void revive_clears_only_left_marks() {
		DmRoomMember member = DmRoomMember.join(1, 2, 5, T0);
		member.leave(30, T0);

		member.revive();

		assertThat(member.isActive()).isTrue();
		assertThat(member.getLeftMessageId()).isNull();
		assertThat(member.getVisibleFromMessageId()).isEqualTo(5);
	}

	@Test
	void system_payload_round_trips() {
		DmMessage message = DmMessage.system(1, DmSystemKind.INVITED, 7L, List.of(8L, 9L), "제목");

		DmSystemPayload payload = message.getSystemPayload();
		assertThat(payload.kind()).isEqualTo(DmSystemKind.INVITED);
		assertThat(payload.actorId()).isEqualTo(7L);
		assertThat(payload.targetIds()).containsExactly(8L, 9L);
		assertThat(payload.title()).isEqualTo("제목");
	}

	@Test
	void image_message_is_visible_image_without_body() {
		DmMessage message = DmMessage.image(1, 2, 3, "11111111-1111-1111-1111-111111111111");

		assertThat(message.getType()).isEqualTo(DmMessageType.IMAGE);
		assertThat(message.getBody()).isNull();
		assertThat(message.getMediaId()).isEqualTo(3L);
		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.VISIBLE);
		assertThat(message.getSenderId()).isEqualTo(2L);
	}
}
