package com.theclimbingnight.user.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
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
class UserSearchRepositoryTest {

	private static final Instant T0 = Instant.parse("2026-11-30T00:00:00Z");

	@Autowired UserRepository users;
	@Autowired UserBlockRepository blocks;

	private long user(String nickname) {
		return users.saveAndFlush(User.create(nickname)).getId();
	}

	private List<String> search(String prefix, long viewerId) {
		return users.searchByNicknamePrefix(prefix, viewerId, PageRequest.of(0, 20)).stream().map(User::getNickname)
				.toList();
	}

	@Test
	void 앞부분이_일치하는_닉네임을_오름차순으로_찾는다() {
		long viewer = user("qxme");
		user("qx클라이밍");
		user("qx홀드");
		user("qx클라");

		assertThat(search("qx클라%", viewer)).containsExactly("qx클라", "qx클라이밍");
	}

	@Test
	void 밑줄은_글자_그대로_찾는다() {
		long viewer = user("qxme");
		user("qa_b");
		user("qaxb");

		assertThat(search("qa!_%", viewer)).containsExactly("qa_b");
	}

	@Test
	void 차단_양방향과_탈퇴자와_나는_뺀다() {
		long viewer = user("qzme");
		long blockedByMe = user("qzb1");
		long blockedMe = user("qzb2");
		long withdrawn = user("qzw");
		user("qzok");
		blocks.save(UserBlock.of(viewer, blockedByMe, T0));
		blocks.save(UserBlock.of(blockedMe, viewer, T0));
		users.findById(withdrawn).orElseThrow().withdraw(T0);
		users.flush();

		assertThat(search("qz%", viewer)).containsExactly("qzok");
	}

	@Test
	void 퍼센트는_글자_그대로_찾는다() {
		long viewer = user("qxme");
		user("qp50%x");
		user("qp50ax");

		assertThat(search("qp50!%%", viewer)).containsExactly("qp50%x");
	}

	@Test
	void 느낌표는_글자_그대로_찾는다() {
		long viewer = user("qxme");
		user("qe!x");
		user("qe!!y");
		user("qeax");

		assertThat(search("qe!!x%", viewer)).containsExactly("qe!x");
		assertThat(search("qe!!!!%", viewer)).containsExactly("qe!!y");
	}
}
