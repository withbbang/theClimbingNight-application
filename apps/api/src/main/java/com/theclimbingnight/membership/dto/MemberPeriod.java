package com.theclimbingnight.membership.dto;

import com.theclimbingnight.attendance.service.AttendancePeriod;
import com.theclimbingnight.attendance.service.DateRange;
import java.time.LocalDate;

/** 회원 표 통계 기간. ALL은 사실상 전체(2000-01-01~2100-12-31). */
public enum MemberPeriod {
	MONTH(AttendancePeriod.MONTH), QUARTER(AttendancePeriod.QUARTER), YEAR(AttendancePeriod.YEAR), ALL(null);

	private static final DateRange ALL_RANGE = new DateRange(LocalDate.of(2000, 1, 1), LocalDate.of(2100, 12, 31));

	private final AttendancePeriod period;

	MemberPeriod(AttendancePeriod period) {
		this.period = period;
	}

	public DateRange rangeOf(LocalDate today) {
		return period == null ? ALL_RANGE : period.rangeOf(today);
	}
}
