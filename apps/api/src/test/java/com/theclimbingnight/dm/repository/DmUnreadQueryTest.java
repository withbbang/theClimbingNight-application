package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmUnreadQueryTest {

	@Autowired DmRoomRepository rooms;
	@Autowired DmMessageRepository messages;
	@Autowired UserRepository users;

	private long me;
	private long other;
	private long blocked;
	private long room;
	private int seq;

	private void seed() {
		me = users.saveAndFlush(User.create("나")).getId();
		other = users.saveAndFlush(User.create("상대")).getId();
		blocked = users.saveAndFlush(User.create("차단")).getId();
		room = rooms.saveAndFlush(DmRoom.group("방", me)).getId();
	}

	private DmMessage send(long sender) {
		String cid = String.format("00000000-0000-0000-0000-%012d", ++seq);
		return messages.saveAndFlush(DmMessage.text(room, sender, "m" + seq, cid));
	}

	@Test
	void caps_at_100() {
		seed();
		for (int i = 0; i < 150; i++) {
			send(other);
		}

		assertThat(messages.countUnread(room, 0L, me, List.of(-1L))).isEqualTo(100);
	}

	@Test
	void excludes_own_system_deleted_hidden_and_blocked_sender() {
		seed();
		DmMessage first = send(other);
		send(me);
		messages.saveAndFlush(DmMessage.system(room, DmSystemKind.CREATED, me, List.of(other), null));
		DmMessage deleted = send(other);
		deleted.delete(Instant.parse("2026-11-30T00:00:00Z"));
		DmMessage hidden = send(other);
		hidden.hide(false);
		DmMessage pending = send(other);
		pending.hide(true);
		send(blocked);
		send(other);
		messages.flush();

		// first, 마지막 other 메시지 → 2
		assertThat(messages.countUnread(room, 0L, me, List.of(blocked))).isEqualTo(2);
		// 경계는 배타적: first 이후만
		assertThat(messages.countUnread(room, first.getId(), me, List.of(blocked))).isEqualTo(1);
		// 차단 목록이 비면(센티널) 차단한 사람 글도 센다
		assertThat(messages.countUnread(room, 0L, me, List.of(-1L))).isEqualTo(3);
	}

	@Test
	void counts_sender_who_blocked_me() {
		seed();
		send(blocked);

		// 내가 차단한 목록에 없으면(그가 나를 차단했을 뿐) 센다
		assertThat(messages.countUnread(room, 0L, me, List.of(other))).isEqualTo(1);
	}
}
