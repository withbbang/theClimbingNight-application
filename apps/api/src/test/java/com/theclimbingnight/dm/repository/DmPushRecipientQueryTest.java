package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.push.entity.NotificationSetting;
import com.theclimbingnight.push.entity.PushPlatform;
import com.theclimbingnight.push.entity.PushToken;
import com.theclimbingnight.push.repository.NotificationSettingRepository;
import com.theclimbingnight.push.repository.PushTokenRepository;
import com.theclimbingnight.push.repository.UserPushToken;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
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
class DmPushRecipientQueryTest {

	private static final Instant NOW = Instant.parse("2026-11-30T00:00:00Z");

	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired UserRepository users;
	@Autowired NotificationSettingRepository settings;
	@Autowired PushTokenRepository tokens;
	@Autowired EntityManager em;

	private long sender;
	private long room;

	private long user(String nickname) {
		return users.saveAndFlush(User.create(nickname)).getId();
	}

	private long member(String nickname) {
		long id = user(nickname);
		members.saveAndFlush(DmRoomMember.join(room, id, 0, NOW));
		return id;
	}

	private void seed() {
		sender = user("보낸이");
		room = rooms.saveAndFlush(DmRoom.group("방", sender)).getId();
		members.saveAndFlush(DmRoomMember.join(room, sender, 0, NOW));
	}

	@Test
	void 설정_행이_없는_활성_멤버는_받고_보낸_사람은_뺀다() {
		seed();
		long a = member("a");

		assertThat(members.findPushRecipientIds(room, sender)).containsExactly(a);
	}

	@Test
	void 알림을_끈_방과_나간_사람과_dm을_끈_사람은_뺀다() {
		seed();
		long muted = member("muted");
		long left = member("left");
		long off = member("off");
		long on = member("on");
		members.updateMuted(room, muted, true);
		members.findByRoomIdAndUserId(room, left).orElseThrow().leave(0, NOW);
		settings.saveAndFlush(NotificationSetting.create(off, true, true, false));
		settings.saveAndFlush(NotificationSetting.create(on, false, false, true));
		members.flush();
		em.clear();

		assertThat(members.findPushRecipientIds(room, sender)).containsExactly(on);
	}

	@Test
	void 보낸_사람을_차단한_사람은_빼고_반대_방향_차단은_받는다() {
		seed();
		long blocker = member("blocker");
		long blockedBySender = member("blockedBySender");
		em.persist(UserBlock.of(blocker, sender, NOW));
		em.persist(UserBlock.of(sender, blockedBySender, NOW));
		em.flush();

		assertThat(members.findPushRecipientIds(room, sender)).containsExactly(blockedBySender);
	}

	@Test
	void 탈퇴한_사용자는_뺀다() {
		seed();
		long gone = member("gone");
		long ok = member("ok");
		User user = users.findById(gone).orElseThrow();
		user.withdraw(NOW);
		users.saveAndFlush(user);

		assertThat(members.findPushRecipientIds(room, sender)).containsExactly(ok);
	}

	@Test
	void 사용자별_토큰_쌍을_돌려준다() {
		seed();
		long a = member("a");
		long b = member("b");
		long none = member("none");
		tokens.saveAndFlush(PushToken.register(a, "ExponentPushToken[a1]", PushPlatform.IOS, NOW));
		tokens.saveAndFlush(PushToken.register(a, "ExponentPushToken[a2]", PushPlatform.ANDROID, NOW));
		tokens.saveAndFlush(PushToken.register(b, "ExponentPushToken[b1]", PushPlatform.IOS, NOW));

		List<UserPushToken> found = tokens.findTokensOfUsers(List.of(a, b, none));

		assertThat(found).extracting(UserPushToken::userId, UserPushToken::token).containsExactly(
				org.assertj.core.groups.Tuple.tuple(a, "ExponentPushToken[a1]"),
				org.assertj.core.groups.Tuple.tuple(a, "ExponentPushToken[a2]"),
				org.assertj.core.groups.Tuple.tuple(b, "ExponentPushToken[b1]"));
	}
}
