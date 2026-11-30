package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.ArrayList;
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
class DmMessageRepositoryTest {

	@Autowired DmRoomRepository rooms;
	@Autowired DmMessageRepository messages;
	@Autowired UserRepository users;

	private long room;
	private final List<Long> ids = new ArrayList<>();

	private void seed(int count) {
		long a = users.saveAndFlush(User.create("가")).getId();
		long b = users.saveAndFlush(User.create("나")).getId();
		room = rooms.saveAndFlush(DmRoom.direct(a, b, a)).getId();
		long other = rooms.saveAndFlush(DmRoom.group("다른방", a)).getId();
		messages.saveAndFlush(DmMessage.text(other, a, "다른 방", "00000000-0000-0000-0000-000000000000"));
		for (int i = 0; i < count; i++) {
			String cid = String.format("00000000-0000-0000-0000-%012d", i + 1);
			ids.add(messages.saveAndFlush(DmMessage.text(room, a, "m" + i, cid)).getId());
		}
	}

	@Test
	void before_page_respects_visible_from() {
		seed(5);

		List<DmMessage> all = messages.findPageBefore(room, 0L, Long.MAX_VALUE, PageRequest.of(0, 10));
		List<DmMessage> visible = messages.findPageBefore(room, ids.get(1), Long.MAX_VALUE, PageRequest.of(0, 10));
		List<DmMessage> before = messages.findPageBefore(room, ids.get(1), ids.get(4), PageRequest.of(0, 2));

		assertThat(all).extracting(DmMessage::getId).containsExactly(ids.get(4), ids.get(3), ids.get(2), ids.get(1),
				ids.get(0));
		// 경계 id는 배타적이라 보이지 않는다
		assertThat(visible).extracting(DmMessage::getId).containsExactly(ids.get(4), ids.get(3), ids.get(2));
		assertThat(before).extracting(DmMessage::getId).containsExactly(ids.get(3), ids.get(2));
	}

	@Test
	void after_page_ascending_limit() {
		seed(5);

		List<DmMessage> page = messages.findPageAfter(room, 0L, ids.get(0), PageRequest.of(0, 3));
		List<DmMessage> clipped = messages.findPageAfter(room, ids.get(2), ids.get(0), PageRequest.of(0, 10));

		assertThat(page).extracting(DmMessage::getId).containsExactly(ids.get(1), ids.get(2), ids.get(3));
		assertThat(clipped).extracting(DmMessage::getId).containsExactly(ids.get(3), ids.get(4));
	}
}
