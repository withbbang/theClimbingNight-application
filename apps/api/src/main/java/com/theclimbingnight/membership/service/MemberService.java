package com.theclimbingnight.membership.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.membership.dto.MemberResponse;
import com.theclimbingnight.common.TimeZones;
import com.theclimbingnight.attendance.service.DateRange;
import com.theclimbingnight.meetup.repository.MeetupRepository;
import com.theclimbingnight.membership.dto.MemberAttendance;
import com.theclimbingnight.membership.dto.MemberPenalties;
import com.theclimbingnight.membership.dto.MemberPeriod;
import com.theclimbingnight.membership.dto.MemberSort;
import com.theclimbingnight.membership.repository.MemberRow;
import com.theclimbingnight.membership.repository.MemberStatsQueryRepository;
import com.theclimbingnight.penalty.service.PenaltyService;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class MemberService {

	private final MemberStatsQueryRepository memberStatsQueryRepository;
	private final UserRepository userRepository;
	private final ApplicationEventPublisher eventPublisher;
	private final MeetupRepository meetupRepository;
	private final PenaltyService penaltyService;
	private final Clock clock;

	public MemberService(MemberStatsQueryRepository memberStatsQueryRepository, UserRepository userRepository,
			ApplicationEventPublisher eventPublisher, MeetupRepository meetupRepository,
			PenaltyService penaltyService, Clock clock) {
		this.memberStatsQueryRepository = memberStatsQueryRepository;
		this.userRepository = userRepository;
		this.eventPublisher = eventPublisher;
		this.meetupRepository = meetupRepository;
		this.penaltyService = penaltyService;
		this.clock = clock;
	}

	/** 분모(기간 안 기록이 끝난 열린 벙 수)는 모두에게 같다. 참석률은 소수 첫째 자리 반올림, 분모가 0이면 null. */
	public PageResponse<MemberResponse> list(String q, Role role, MemberPeriod period, MemberSort sort, int page,
			int size) {
		String keyword = q == null || q.isBlank() ? null : q.strip();
		DateRange range = period.rangeOf(clock.instant().atZone(TimeZones.KST).toLocalDate());
		Instant from = range.start();
		Instant to = range.endExclusive();
		long held = meetupRepository.countHeld(from, to);
		return PageResponse.from(memberStatsQueryRepository.search(keyword, role, from, to,
				penaltyService.recentFrom(), sort, PageRequest.of(page, size)), row -> toResponse(row, held));
	}

	private MemberResponse toResponse(MemberRow row, long held) {
		BigDecimal rate = held == 0 ? null
				: BigDecimal.valueOf(row.attended() * 100).divide(BigDecimal.valueOf(held), 1, RoundingMode.HALF_UP);
		return new MemberResponse(row.userId(), row.nickname(), row.role(), row.rosterMemberId(),
				row.somoimNickname(), row.createdAt().atZone(TimeZones.KST).toOffsetDateTime(),
				new MemberAttendance(row.attended(), held, rate),
				new MemberPenalties(row.penaltyTotal(), row.penaltyRecent()));
	}

	/**
	 * 활성 MEMBER만 USER로 내린다. 명부 연결은 그대로 둬 재승인 때 이어지게 한다.
	 * 다가오는 벙 신청은 {@link MemberRevokedEvent}를 받은 벙 쪽 리스너가 같은 트랜잭션에서 취소한다.
	 * ADMIN은 이 API로 내리지 않는다.
	 */
	@Transactional
	public void revoke(long userId) {
		User user = userRepository.findByIdForUpdate(userId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		if (!user.isActive() || user.getRole() != Role.MEMBER) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
		user.changeRole(Role.USER);
		eventPublisher.publishEvent(new MemberRevokedEvent(userId));
	}
}
