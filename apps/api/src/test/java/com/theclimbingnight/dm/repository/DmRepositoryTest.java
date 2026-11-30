package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.dao.DataIntegrityViolationException;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmRepositoryTest {

	private static final Instant T0 = Instant.parse("2026-11-30T12:00:00Z");

	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired UserRepository users;
	@Autowired EntityManager em;

	private long user(String nickname) {
		return users.saveAndFlush(User.create(nickname)).getId();
	}

	@Test
	void direct_key_is_unique() {
		long a = user("가");
		long b = user("나");
		rooms.saveAndFlush(DmRoom.direct(a, b, a));

		assertThatThrownBy(() -> rooms.saveAndFlush(DmRoom.direct(b, a, b)))
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void client_message_id_unique_per_sender() {
		long a = user("가");
		long b = user("나");
		long room = rooms.saveAndFlush(DmRoom.direct(a, b, a)).getId();
		String cid = "11111111-1111-1111-1111-111111111111";
		messages.saveAndFlush(DmMessage.text(room, a, "안녕", cid));

		messages.saveAndFlush(DmMessage.text(room, b, "안녕", cid));
		assertThat(messages.findBySenderIdAndClientMessageId(b, cid)).isPresent();
		assertThatThrownBy(() -> messages.saveAndFlush(DmMessage.text(room, a, "또", cid)))
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void member_and_system_payload_persist() {
		long a = user("가");
		long room = rooms.saveAndFlush(DmRoom.group("방", a)).getId();
		members.saveAndFlush(DmRoomMember.join(room, a, 0, T0));
		long id = messages.saveAndFlush(DmMessage.system(room, DmSystemKind.CREATED, a, List.of(a), "방")).getId();
		em.clear();

		assertThat(members.findByRoomIdAndUserId(room, a)).isPresent();
		assertThat(messages.findById(id).orElseThrow().getSystemPayload().targetIds()).containsExactly(a);
		assertThat(rooms.findByIdForUpdate(room)).isPresent();
		assertThat(rooms.findByDirectKey("0:0")).isEmpty();
	}

	@Test
	void update_muted_changes_only_active_members_muted_column() {
		long a = user("가");
		long b = user("나");
		long roomId = rooms.saveAndFlush(DmRoom.group(null, a)).getId();
		members.saveAndFlush(DmRoomMember.join(roomId, a, 0, T0));
		DmRoomMember gone = DmRoomMember.join(roomId, b, 0, T0);
		gone.leave(5, T0);
		members.saveAndFlush(gone);
		em.clear();

		assertThat(members.updateMuted(roomId, a, true)).isEqualTo(1);
		assertThat(members.updateMuted(roomId, b, true)).isZero();
		em.clear();

		assertThat(members.findByRoomIdAndUserId(roomId, a).orElseThrow().isMuted()).isTrue();
		assertThat(members.findByRoomIdAndUserId(roomId, b).orElseThrow().isMuted()).isFalse();
	}
}
