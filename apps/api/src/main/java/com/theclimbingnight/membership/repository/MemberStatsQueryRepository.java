package com.theclimbingnight.membership.repository;

import com.theclimbingnight.common.LikePatterns;
import com.theclimbingnight.membership.dto.MemberSort;
import com.theclimbingnight.user.entity.Role;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

/** 회원 표: 참석 수·블랙리스트 수를 한 쿼리에서 집계하고 정렬·페이지를 DB에서 한다. */
@Repository
public class MemberStatsQueryRepository {

	private static final String FROM_WHERE = "from User u left join RosterMember r on r.user = u "
			+ "where u.status = com.theclimbingnight.user.entity.UserStatus.ACTIVE "
			+ "and u.role in :roles "
			+ "and (:q is null or lower(u.nickname) like lower(concat('%', :q, '%')) escape '!' "
			+ "or lower(r.somoimNickname) like lower(concat('%', :q, '%')) escape '!')";

	@PersistenceContext
	private EntityManager em;

	/**
	 * q는 부분일치 검색어(와일드카드는 글자 그대로 찾는다).
	 * 활성 MEMBER·ADMIN(role이 있으면 그 역할만). 참석 수는 AttendanceRepository.countAttended와 같은 조건,
	 * 블랙리스트는 취소되지 않은 것만(최근은 벙 시작이 recentFrom 이상).
	 */
	public Page<MemberRow> search(String q, Role role, Instant from, Instant to, Instant recentFrom, MemberSort sort,
			Pageable pageable) {
		String escaped = LikePatterns.escape(q);
		List<Role> roles = role == null ? List.of(Role.MEMBER, Role.ADMIN) : List.of(role);
		String select = "select u.id, u.nickname, u.role, r.id, r.somoimNickname, u.createdAt, "
				+ "(select count(a) from Attendance a where a.rosterMember = r "
				+ "and a.result = com.theclimbingnight.attendance.entity.AttendanceResult.ATTENDED "
				+ "and a.meetup.status = com.theclimbingnight.meetup.entity.MeetupStatus.OPEN "
				+ "and a.meetup.startsAt >= :from and a.meetup.startsAt < :to "
				+ "and (a.meetup.attendanceRecordedAt is not null "
				+ "or a.meetup.source = com.theclimbingnight.meetup.entity.MeetupSource.IMPORT)) as attended, "
				+ "(select count(p) from Penalty p where p.rosterMember = r and p.revokedAt is null) as penaltyTotal, "
				+ "(select count(p) from Penalty p where p.rosterMember = r and p.revokedAt is null "
				+ "and p.meetup.startsAt >= :recentFrom) as penaltyRecent ";
		var query = em.createQuery(select + FROM_WHERE + " order by " + sort.orderBy(), Object[].class)
				.setParameter("roles", roles).setParameter("q", escaped).setParameter("from", from).setParameter("to", to)
				.setParameter("recentFrom", recentFrom).setFirstResult((int) pageable.getOffset())
				.setMaxResults(pageable.getPageSize());
		List<MemberRow> rows = query.getResultList().stream()
				.map(c -> new MemberRow((Long) c[0], (String) c[1], (Role) c[2], (Long) c[3], (String) c[4],
						(Instant) c[5], (Long) c[6], (Long) c[7], (Long) c[8]))
				.toList();
		long total = em.createQuery("select count(u) " + FROM_WHERE, Long.class).setParameter("roles", roles)
				.setParameter("q", escaped).getSingleResult();
		return new PageImpl<>(rows, pageable, total);
	}
}
