package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.moderation.dto.ReportDmMessageResponse;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmReportContextTest {

	private static final Instant T0 = Instant.parse("2026-11-30T12:00:00Z");

	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired UserRepository users;
	@Autowired com.theclimbingnight.moderation.repository.ReportRepository reports;
	@Autowired com.theclimbingnight.moderation.repository.DmReportScopeRepository scopes;

	private DmReportContext context;
	private long sender;
	private long reporter;
	private long room;
	private final List<Long> ids = new ArrayList<>();

	@BeforeEach
	void setUp() {
		context = new DmReportContext(rooms, members, messages, new DmMessageMapper(users, mock(UserAvatars.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class)),
				scopes);
		sender = users.saveAndFlush(User.create("보낸이")).getId();
		reporter = users.saveAndFlush(User.create("신고자")).getId();
		room = rooms.saveAndFlush(DmRoom.group("방", sender)).getId();
		members.saveAndFlush(DmRoomMember.join(room, sender, 0, T0));
	}

	private void seed(int count) {
		for (int i = 0; i < count; i++) {
			String cid = String.format("00000000-0000-0000-0000-%012d", i + 1);
			ids.add(messages.saveAndFlush(DmMessage.text(room, sender, "m" + i, cid)).getId());
		}
	}

	private static List<Long> idsOf(List<DmAdminMessageResponse> list) {
		return list.stream().map(DmAdminMessageResponse::id).toList();
	}

	@Test
	void context_limited_to_reporter_visible_range() {
		seed(9);
		// 신고자는 ids[2] 다음(ids[3])부터 보이고 ids[6]까지 보다가 나갔다
		DmRoomMember member = members.saveAndFlush(DmRoomMember.join(room, reporter, ids.get(2), T0));
		member.leave(ids.get(6), T0);
		members.saveAndFlush(member);

		ReportDmMessageResponse result = context.of(ids.get(4), reporter);

		assertThat(result.message().id()).isEqualTo(ids.get(4));
		assertThat(idsOf(result.before())).containsExactly(ids.get(3));
		assertThat(idsOf(result.after())).containsExactly(ids.get(5), ids.get(6));
		assertThat(result.roomId()).isEqualTo(room);
		assertThat(result.roomType()).isEqualTo("GROUP");
	}

	@Test
	void context_includes_deleted_with_body_and_flag() {
		seed(3);
		members.saveAndFlush(DmRoomMember.join(room, reporter, 0, T0));
		DmMessage deleted = messages.findById(ids.get(2)).orElseThrow();
		deleted.delete(T0);
		DmMessage hidden = messages.findById(ids.get(0)).orElseThrow();
		hidden.hide(false);
		messages.flush();

		ReportDmMessageResponse result = context.of(ids.get(1), reporter);

		assertThat(result.after()).singleElement().satisfies(m -> {
			assertThat(m.deleted()).isTrue();
			assertThat(m.body()).isEqualTo("m2");
		});
		assertThat(result.before()).singleElement().satisfies(m -> {
			assertThat(m.deleted()).isFalse();
			assertThat(m.status()).isEqualTo("HIDDEN");
			assertThat(m.body()).isEqualTo("m0");
		});
		assertThat(result.message().sender().nickname()).isEqualTo("보낸이");
	}

	@Test
	void ten_before_ten_after_in_ascending_order() {
		seed(30);
		members.saveAndFlush(DmRoomMember.join(room, reporter, 0, T0));

		ReportDmMessageResponse result = context.of(ids.get(15), reporter);

		assertThat(idsOf(result.before())).containsExactlyElementsOf(ids.subList(5, 15));
		assertThat(idsOf(result.after())).containsExactlyElementsOf(ids.subList(16, 26));
	}

	@Test
	void missing_reporter_member_gives_empty_context() {
		seed(3);

		ReportDmMessageResponse result = context.of(ids.get(1), reporter);

		assertThat(result.message().id()).isEqualTo(ids.get(1));
		assertThat(result.before()).isEmpty();
		assertThat(result.after()).isEmpty();
	}

	private void report(long messageId, long visibleFrom) {
		var saved = reports.saveAndFlush(com.theclimbingnight.moderation.entity.Report.open(reporter,
				com.theclimbingnight.moderation.entity.ReportTargetType.DM_MESSAGE, messageId,
				com.theclimbingnight.moderation.entity.ReportReason.SPAM, null));
		scopes.saveAndFlush(com.theclimbingnight.moderation.entity.DmReportScope.of(saved.getId(), visibleFrom));
	}

	@Test
	void context_survives_reporter_leaving_direct() {
		seed(9);
		DmRoomMember member = members.saveAndFlush(DmRoomMember.join(room, reporter, ids.get(2), T0));
		report(ids.get(4), ids.get(2));
		// 1:1에서 나가면 보이는 시작점이 마지막 메시지로 올라간다
		member.leave(ids.get(8), T0);
		member.resetVisibleFrom(ids.get(8));
		members.saveAndFlush(member);

		ReportDmMessageResponse result = context.of(ids.get(4), reporter);

		assertThat(idsOf(result.before())).containsExactly(ids.get(3));
		assertThat(idsOf(result.after())).containsExactly(ids.get(5), ids.get(6), ids.get(7), ids.get(8));
	}

	@Test
	void group_rejoin_excludes_messages_sent_while_reporter_was_out() {
		seed(10);
		DmRoomMember member = members.saveAndFlush(DmRoomMember.join(room, reporter, 0, T0));
		report(ids.get(2), 0);
		// 신고 뒤 ids[4]까지 보고 나갔다가, ids[7]까지 쌓인 뒤 다시 초대되어 ids[7] 다음부터 본다
		member.leave(ids.get(4), T0);
		members.saveAndFlush(member);
		member.rejoin(ids.get(7));
		members.saveAndFlush(member);

		ReportDmMessageResponse result = context.of(ids.get(2), reporter);

		assertThat(idsOf(result.before())).containsExactly(ids.get(0), ids.get(1));
		assertThat(idsOf(result.after())).containsExactly(ids.get(8), ids.get(9));
	}

	@Test
	void context_survives_reporter_withdrawal() {
		seed(6);
		DmRoomMember member = members.saveAndFlush(DmRoomMember.join(room, reporter, 0, T0));
		report(ids.get(3), 0);
		// 탈퇴: 방을 나가고 보이는 시작점을 마지막 메시지로 올린다
		member.leave(ids.get(5), T0);
		member.resetVisibleFrom(ids.get(5));
		members.saveAndFlush(member);

		ReportDmMessageResponse result = context.of(ids.get(3), reporter);

		assertThat(idsOf(result.before())).containsExactly(ids.get(0), ids.get(1), ids.get(2));
		assertThat(idsOf(result.after())).containsExactly(ids.get(4), ids.get(5));
	}
}
