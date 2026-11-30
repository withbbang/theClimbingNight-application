package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.data.domain.PageRequest;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmRoomListQueryTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");

	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired UserRepository users;

	private int seq;

	private long user(String nick) {
		return users.saveAndFlush(User.create(nick)).getId();
	}

	/** 방을 만들고 메시지 count개를 보낸 뒤 마지막 메시지 id를 방에 기록한다. */
	private DmRoom room(DmRoom room, long sender, int count) {
		DmRoom saved = rooms.saveAndFlush(room);
		DmMessage last = null;
		for (int i = 0; i < count; i++) {
			String cid = String.format("00000000-0000-0000-0000-%012d", ++seq);
			last = messages.saveAndFlush(DmMessage.text(saved.getId(), sender, "m" + seq, cid));
		}
		if (last != null) {
			saved.recordMessage(last.getId(), NOW);
			rooms.saveAndFlush(saved);
		}
		return saved;
	}

	private DmRoomMember join(DmRoom room, long userId, long visibleFrom) {
		return members.saveAndFlush(DmRoomMember.join(room.getId(), userId, visibleFrom, NOW));
	}

	private static String key(long a, long b) {
		return Math.min(a, b) + ":" + Math.max(a, b);
	}

	private long me;
	private DmRoom group1;
	private DmRoom group2;
	private DmRoom blockedMeDirect;

	private void seed() {
		me = user("나");
		long empty = user("빈방");
		long leftDirect = user("나간1대1");
		long iBlocked = user("내가차단");
		long blockedMe = user("나를차단");
		long peer = user("동료");

		// 1) 메시지 없는 1:1
		join(room(DmRoom.direct(me, empty, me), me, 0), me, 0);
		// 2) 내가 나간 1:1(나간 뒤 새 메시지 없음): 멤버 행이 나간 상태
		DmRoom leftRoom = room(DmRoom.direct(me, leftDirect, me), leftDirect, 1);
		join(leftRoom, me, 0).leave(leftRoom.getLastMessageId(), NOW);
		members.flush();
		// 3) 내가 나간 단체방
		DmRoom leftGroup = room(DmRoom.group("나간방", peer), peer, 2);
		join(leftGroup, me, 0).leave(leftGroup.getLastMessageId(), NOW);
		members.flush();
		// 4) 내가 차단한 상대와의 1:1(목록에서 제외 키로 거른다)
		join(room(DmRoom.direct(me, iBlocked, me), iBlocked, 1), me, 0);
		// 5) 나를 차단한 상대와의 1:1(보인다)
		blockedMeDirect = room(DmRoom.direct(me, blockedMe, me), blockedMe, 1);
		join(blockedMeDirect, me, 0);
		// 6) 정상 단체방 두 개
		group1 = room(DmRoom.group("팟1", peer), peer, 3);
		join(group1, me, 0);
		group2 = room(DmRoom.group("팟2", peer), peer, 2);
		join(group2, me, 0);
		// 7) 초대받은 단체방: visibleFrom이 마지막 메시지와 같아 보이는 메시지가 없다
		DmRoom invitedNoVisible = room(DmRoom.group("안보임", peer), peer, 2);
		join(invitedNoVisible, me, invitedNoVisible.getLastMessageId());
		iBlockedKey = key(me, iBlocked);
	}

	private String iBlockedKey;

	@Test
	void lists_only_visible_rooms_in_descending_last_message_order() {
		seed();

		List<DmRoom> listed = rooms.findListedRooms(me, Long.MAX_VALUE, List.of(iBlockedKey), PageRequest.of(0, 20));

		// 나를 차단한 1:1(blockedMeDirect), group1, group2만. 마지막 메시지가 큰 순.
		assertThat(listed).extracting(DmRoom::getId).containsExactly(group2.getId(), group1.getId(),
				blockedMeDirect.getId());
		assertThat(listed).extracting(DmRoom::getLastMessageId).isSortedAccordingTo(java.util.Comparator.reverseOrder());
	}

	@Test
	void sentinel_key_excludes_nothing_so_blocked_direct_is_listed() {
		seed();

		List<DmRoom> listed = rooms.findListedRooms(me, Long.MAX_VALUE, List.of("-"), PageRequest.of(0, 20));

		assertThat(listed).hasSize(4);
	}

	@Test
	void cursor_walk_uses_strict_less_than_boundary() {
		seed();

		List<DmRoom> first = rooms.findListedRooms(me, Long.MAX_VALUE, List.of(iBlockedKey), PageRequest.of(0, 2));
		long boundary = first.get(1).getLastMessageId();
		List<DmRoom> second = rooms.findListedRooms(me, boundary, List.of(iBlockedKey), PageRequest.of(0, 2));

		assertThat(first).extracting(DmRoom::getId).containsExactly(group2.getId(), group1.getId());
		// 경계 방(group1)은 두 번째 쪽에 다시 나오지 않는다
		assertThat(second).extracting(DmRoom::getId).containsExactly(blockedMeDirect.getId());
	}
}
