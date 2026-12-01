package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import com.theclimbingnight.dm.entity.DmRoomMember;
import jakarta.persistence.EntityManager;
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
	@Autowired DmRoomMemberRepository members;
	@Autowired EntityManager em;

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

	private static final Instant NOW = Instant.parse("2026-11-30T00:00:00Z");

	private Map<Long, Long> count(long viewer, List<Long> roomIds, List<Long> blockedIds) {
		return messages.countUnreadByRoom(viewer, roomIds, blockedIds).stream()
				.collect(Collectors.toMap(DmUnreadCount::getRoomId, DmUnreadCount::getCount));
	}

	private long newRoom() {
		return rooms.saveAndFlush(DmRoom.group("방", me)).getId();
	}

	private void join(long roomId, long userId, long visibleFrom) {
		members.saveAndFlush(DmRoomMember.join(roomId, userId, visibleFrom, NOW));
	}

	@Test
	void counts_per_room_in_one_query_and_omits_zero_rooms() {
		seed();
		long second = newRoom();
		long third = newRoom();
		join(room, me, 0);
		join(second, me, 0);
		join(third, me, 0);
		send(other);
		send(other);
		for (int i = 0; i < 150; i++) {
			messages.save(DmMessage.text(third, other, "t" + i, String.format("11111111-0000-0000-0000-%012d", i)));
		}
		messages.flush();

		Map<Long, Long> result = count(me, List.of(room, second, third), List.of(-1L));

		assertThat(result).containsOnlyKeys(room, third);
		assertThat(result.get(room)).isEqualTo(2);
		assertThat(result.get(third)).isEqualTo(100);
	}

	@Test
	void caps_each_room_at_100_in_the_query() {
		seed();
		long ninetyNine = newRoom();
		long hundred = newRoom();
		long hundredOne = newRoom();
		join(ninetyNine, me, 0);
		join(hundred, me, 0);
		join(hundredOne, me, 0);
		int n = 0;
		for (long[] spec : new long[][] {{ninetyNine, 99}, {hundred, 100}, {hundredOne, 101}}) {
			for (int i = 0; i < spec[1]; i++) {
				messages.save(DmMessage.text(spec[0], other, "c", String.format("22222222-0000-0000-0000-%012d", n++)));
			}
		}
		// 상한 안쪽에 세지 않는 글(삭제)이 끼어도 센 글로 100을 채워야 한다.
		DmMessage deleted = messages.save(DmMessage.text(ninetyNine, other, "d", "33333333-0000-0000-0000-000000000000"));
		deleted.delete(NOW);
		messages.flush();

		Map<Long, Long> result = count(me, List.of(ninetyNine, hundred, hundredOne), List.of(-1L));

		assertThat(result.get(ninetyNine)).isEqualTo(99);
		assertThat(result.get(hundred)).isEqualTo(100);
		assertThat(result.get(hundredOne)).isEqualTo(100);
	}

	@Test
	void excludes_own_system_deleted_hidden_and_blocked_sender() {
		seed();
		join(room, me, 0);
		DmMessage first = send(other);
		send(me);
		messages.saveAndFlush(DmMessage.system(room, DmSystemKind.CREATED, me, List.of(other), null));
		DmMessage deleted = send(other);
		deleted.delete(NOW);
		DmMessage hidden = send(other);
		hidden.hide(false);
		DmMessage pending = send(other);
		pending.hide(true);
		send(blocked);
		send(other);
		messages.flush();

		// first, 마지막 other 메시지 -> 2
		assertThat(count(me, List.of(room), List.of(blocked)).get(room)).isEqualTo(2);
		// 차단 목록이 비면(센티널) 차단한 사람 글도 센다
		assertThat(count(me, List.of(room), List.of(-1L)).get(room)).isEqualTo(3);
		// 경계는 배타적: lastRead가 first면 그 이후만
		members.advanceLastRead(room, me, first.getId());
		em.clear();
		assertThat(count(me, List.of(room), List.of(blocked)).get(room)).isEqualTo(1);
	}

	@Test
	void visible_from_beyond_last_read_wins() {
		seed();
		DmMessage a = send(other);
		send(other);
		send(other);
		DmRoomMember mine = DmRoomMember.join(room, me, a.getId(), NOW);
		org.springframework.test.util.ReflectionTestUtils.setField(mine, "lastReadMessageId", 0L);
		members.saveAndFlush(mine);

		// lastRead 0, visibleFrom a -> a 뒤 두 건만
		assertThat(count(me, List.of(room), List.of(-1L)).get(room)).isEqualTo(2);
	}

	@Test
	void left_room_is_not_in_result() {
		seed();
		DmRoomMember mine = DmRoomMember.join(room, me, 0, NOW);
		mine.leave(0, NOW);
		members.saveAndFlush(mine);
		send(other);

		assertThat(count(me, List.of(room), List.of(-1L))).isEmpty();
	}

	@Test
	void only_rooms_where_viewer_is_member() {
		seed();
		join(room, other, 0);
		send(other);

		assertThat(count(me, List.of(room), List.of(-1L))).isEmpty();
	}

	@Test
	void counts_sender_who_blocked_me() {
		seed();
		join(room, me, 0);
		send(blocked);

		// 내가 차단한 목록에 없으면(그가 나를 차단했을 뿐) 센다
		assertThat(count(me, List.of(room), List.of(other)).get(room)).isEqualTo(1);
	}
}
