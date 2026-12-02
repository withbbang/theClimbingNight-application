package com.theclimbingnight.membership.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.attendance.entity.Attendance;
import com.theclimbingnight.attendance.repository.AttendanceRepository;
import com.theclimbingnight.meetup.entity.Meetup;
import com.theclimbingnight.meetup.entity.MeetupSpec;
import com.theclimbingnight.meetup.repository.MeetupRepository;
import com.theclimbingnight.membership.dto.MemberSort;
import com.theclimbingnight.penalty.entity.Penalty;
import com.theclimbingnight.penalty.entity.PenaltyType;
import com.theclimbingnight.penalty.repository.PenaltyRepository;
import com.theclimbingnight.roster.entity.RosterMember;
import com.theclimbingnight.roster.entity.RosterSource;
import com.theclimbingnight.roster.repository.RosterMemberRepository;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.data.domain.PageRequest;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class,
		MemberStatsQueryRepository.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class MemberStatsQueryRepositoryTest {

	/** 2026-10-01 00:00 KST ~ 2027-01-01 00:00 KST (4분기). */
	private static final Instant FROM = Instant.parse("2026-09-30T15:00:00Z");
	private static final Instant TO = Instant.parse("2026-12-31T15:00:00Z");
	private static final Instant RECENT_FROM = Instant.parse("2026-11-01T00:00:00Z");
	private static final Instant RECORDED = Instant.parse("2026-12-01T00:00:00Z");

	@Autowired
	MemberStatsQueryRepository repository;
	@Autowired
	UserRepository userRepository;
	@Autowired
	RosterMemberRepository rosterMemberRepository;
	@Autowired
	MeetupRepository meetupRepository;
	@Autowired
	AttendanceRepository attendanceRepository;
	@Autowired
	PenaltyRepository penaltyRepository;

	private User admin;

	@BeforeEach
	void setUp() {
		admin = userRepository.save(User.create("stats-admin"));
	}

	private User user(String nickname, Role role) {
		User user = User.create(nickname);
		user.changeRole(role);
		return userRepository.save(user);
	}

	private RosterMember roster(User user) {
		RosterMember roster = RosterMember.create("소모임" + user.getNickname(), null, RosterSource.IMPORT);
		roster.linkTo(user);
		return rosterMemberRepository.save(roster);
	}

	private Meetup meetup(Instant startsAt, boolean recorded) {
		Meetup meetup = Meetup.create(new MeetupSpec("벙", null, null, startsAt, null, 10, 24, true), null);
		if (recorded) {
			meetup.markAttendanceRecorded(RECORDED);
		}
		return meetupRepository.save(meetup);
	}

	private void attend(Meetup meetup, RosterMember roster) {
		attendanceRepository.save(Attendance.auto(meetup, roster));
	}

	private Penalty penalize(RosterMember roster, Meetup meetup) {
		return penaltyRepository.save(Penalty.create(roster, meetup, PenaltyType.NO_SHOW, admin));
	}

	private List<MemberRow> search(String q, Role role, MemberSort sort) {
		userRepository.flush();
		return repository.search(q, role, FROM, TO, RECENT_FROM, sort, PageRequest.of(0, 100)).getContent();
	}

	private MemberRow row(List<MemberRow> rows, User user) {
		return rows.stream().filter(r -> r.userId() == user.getId()).findFirst().orElseThrow();
	}

	@Test
	void 기간_안의_참석만_센다() {
		// given
		User me = user("기간회원", Role.MEMBER);
		RosterMember roster = roster(me);
		attend(meetup(FROM, true), roster);
		attend(meetup(FROM.minusSeconds(60), true), roster);
		attend(meetup(TO.minusSeconds(60), true), roster);
		attend(meetup(TO, true), roster);

		// when
		MemberRow row = row(search("기간회원", null, MemberSort.DEFAULT), me);

		// then
		assertThat(row.attended()).isEqualTo(2);
	}

	@Test
	void 취소된_벙과_기록_전_벙은_세지_않는다() {
		// given
		User me = user("기록회원", Role.MEMBER);
		RosterMember roster = roster(me);
		Meetup canceled = meetup(FROM.plusSeconds(60), true);
		attend(canceled, roster);
		canceled.cancel(RECORDED);
		attend(meetup(FROM.plusSeconds(120), false), roster);
		attend(meetup(FROM.plusSeconds(180), true), roster);

		// when
		MemberRow row = row(search("기록회원", null, MemberSort.DEFAULT), me);

		// then
		assertThat(row.attended()).isEqualTo(1);
	}

	@Test
	void 취소된_블랙리스트는_세지_않는다() {
		// given
		User me = user("벌점회원", Role.MEMBER);
		RosterMember roster = roster(me);
		penalize(roster, meetup(RECENT_FROM.plusSeconds(60), true));
		penalize(roster, meetup(FROM.plusSeconds(60), true));
		Penalty revoked = penalize(roster, meetup(RECENT_FROM.plusSeconds(120), true));
		revoked.revoke(admin, "사유", RECORDED);

		// when
		MemberRow row = row(search("벌점회원", null, MemberSort.DEFAULT), me);

		// then
		assertThat(row.penaltyTotal()).isEqualTo(2);
		assertThat(row.penaltyRecent()).isEqualTo(1);
	}

	@Test
	void 참석_많은_순으로_정렬한다() {
		// given
		User few = user("정렬적음", Role.MEMBER);
		User many = user("정렬많음", Role.MEMBER);
		User tieA = user("정렬동률A", Role.MEMBER);
		User tieB = user("정렬동률B", Role.MEMBER);
		Meetup m1 = meetup(FROM.plusSeconds(60), true);
		Meetup m2 = meetup(FROM.plusSeconds(120), true);
		attend(m1, roster(few));
		RosterMember manyRoster = roster(many);
		attend(m1, manyRoster);
		attend(m2, manyRoster);
		attend(m1, roster(tieA));
		attend(m1, roster(tieB));

		// when
		List<MemberRow> rows = search("정렬", null, new MemberSort(MemberSort.Field.ATTENDANCE_RATE, false));

		// then
		assertThat(rows).extracting(MemberRow::userId)
				.containsExactly(many.getId(), few.getId(), tieA.getId(), tieB.getId());
	}

	@Test
	void 최근_블랙리스트_순으로_정렬한다() {
		// given
		User none = user("최근없음", Role.MEMBER);
		User one = user("최근하나", Role.MEMBER);
		User two = user("최근둘", Role.MEMBER);
		roster(none);
		penalize(roster(one), meetup(RECENT_FROM.plusSeconds(60), true));
		RosterMember twoRoster = roster(two);
		penalize(twoRoster, meetup(RECENT_FROM.plusSeconds(120), true));
		penalize(twoRoster, meetup(RECENT_FROM.plusSeconds(180), true));

		// when
		List<MemberRow> rows = search("최근", null, new MemberSort(MemberSort.Field.PENALTY_RECENT, false));

		// then
		assertThat(rows).extracting(MemberRow::userId).containsExactly(two.getId(), one.getId(), none.getId());
	}

	@Test
	void 역할로_거른다() {
		// given
		User member = user("역할멤버", Role.MEMBER);
		User adminUser = user("역할운영", Role.ADMIN);
		user("역할일반", Role.USER);

		// when
		List<MemberRow> admins = search("역할", Role.ADMIN, MemberSort.DEFAULT);
		List<MemberRow> all = search("역할", null, MemberSort.DEFAULT);

		// then
		assertThat(admins).extracting(MemberRow::userId).containsExactly(adminUser.getId());
		assertThat(all).extracting(MemberRow::userId).containsExactlyInAnyOrder(member.getId(), adminUser.getId());
	}

	@Test
	void 명부_없는_운영진도_0으로_나온다() {
		// given
		User noRoster = user("무명부운영", Role.ADMIN);

		// when
		MemberRow row = row(search("무명부운영", null, MemberSort.DEFAULT), noRoster);

		// then
		assertThat(row.rosterMemberId()).isNull();
		assertThat(row.somoimNickname()).isNull();
		assertThat(row.attended()).isZero();
		assertThat(row.penaltyTotal()).isZero();
		assertThat(row.penaltyRecent()).isZero();
		assertThat(row.createdAt()).isNotNull();
	}

	@Test
	void 탈퇴자와_USER는_빠지고_MEMBER와_ADMIN만_명부_닉네임과_함께_나온다() {
		// given
		User member = user("명부멤버", Role.MEMBER);
		User adminUser = user("명부운영진", Role.ADMIN);
		User plain = user("명부일반", Role.USER);
		User withdrawn = user("명부탈퇴", Role.MEMBER);
		withdrawn.withdraw(Instant.parse("2026-01-01T00:00:00Z"));
		RosterMember memberRoster = roster(member);
		roster(plain);

		// when
		List<MemberRow> rows = search(null, null, MemberSort.DEFAULT);

		// then: H2가 다른 테스트와 공유되므로 이 테스트의 사용자만 추려서 본다
		Set<Long> mine = Set.of(member.getId(), adminUser.getId(), plain.getId(), withdrawn.getId());
		List<MemberRow> filtered = rows.stream().filter(r -> mine.contains(r.userId())).toList();
		assertThat(filtered).extracting(MemberRow::userId)
				.containsExactlyInAnyOrder(member.getId(), adminUser.getId());
		MemberRow memberRow = row(filtered, member);
		assertThat(memberRow.rosterMemberId()).isEqualTo(memberRoster.getId());
		assertThat(memberRow.somoimNickname()).isEqualTo("소모임명부멤버");
		assertThat(memberRow.role()).isEqualTo(Role.MEMBER);
		assertThat(row(filtered, adminUser).somoimNickname()).isNull();
	}

	@Test
	void 앱_닉네임이나_소모임_닉네임으로_대소문자_없이_검색한다() {
		// given
		User byApp = user("SearchClimber", Role.MEMBER);
		User bySomoim = user("검색다른이름", Role.MEMBER);
		user("검색무관", Role.MEMBER);
		roster(byApp);
		RosterMember somoim = RosterMember.create("BigWallSearch", null, RosterSource.IMPORT);
		somoim.linkTo(bySomoim);
		rosterMemberRepository.save(somoim);

		// when
		List<MemberRow> appRows = search("searchclimb", null, MemberSort.DEFAULT);
		List<MemberRow> somoimRows = search("bigwallsearch", null, MemberSort.DEFAULT);

		// then
		assertThat(appRows).extracting(MemberRow::userId).containsExactly(byApp.getId());
		assertThat(somoimRows).extracting(MemberRow::userId).containsExactly(bySomoim.getId());
	}

	@Test
	void 검색어의_와일드카드와_이스케이프_문자는_글자_그대로_찾는다() {
		// given
		for (String nickname : List.of("a_b", "axb", "50%", "500", "a\\b", "a!b", "ab")) {
			user(nickname, Role.MEMBER);
		}

		// when, then
		assertThat(nicknames("a_b")).containsExactly("a_b");
		assertThat(nicknames("%")).containsExactly("50%");
		assertThat(nicknames("\\")).containsExactly("a\\b");
		assertThat(nicknames("!")).containsExactly("a!b");
	}

	@Test
	void 소모임_닉네임_검색어도_글자_그대로_찾는다() {
		// given
		RosterMember underscore = RosterMember.create("소_모임", null, RosterSource.IMPORT);
		underscore.linkTo(user("밑줄회원", Role.MEMBER));
		rosterMemberRepository.save(underscore);
		RosterMember plain = RosterMember.create("소x모임", null, RosterSource.IMPORT);
		plain.linkTo(user("엑스회원", Role.MEMBER));
		rosterMemberRepository.save(plain);

		// when, then
		assertThat(nicknames("소_모")).containsExactly("밑줄회원");
	}

	private List<String> nicknames(String q) {
		return search(q, null, MemberSort.DEFAULT).stream().map(MemberRow::nickname).toList();
	}
}
