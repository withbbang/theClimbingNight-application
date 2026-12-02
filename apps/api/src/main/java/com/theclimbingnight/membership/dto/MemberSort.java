package com.theclimbingnight.membership.dto;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;

/**
 * 회원 표 정렬. 쿼리 값은 "필드" 또는 "필드,asc|desc"(방향 생략 시 asc). 열은 enum의 고정 JPQL 조각으로만 바뀐다.
 * 분모가 모두에게 같으므로 attendanceRate는 참석 수 순과 같다.
 */
public record MemberSort(Field field, boolean ascending) {

	public enum Field {
		NICKNAME("nickname", "u.nickname"), JOINED_AT("joinedAt", "u.createdAt"),
		ATTENDANCE_RATE("attendanceRate", "attended"), PENALTY_TOTAL("penaltyTotal", "penaltyTotal"),
		PENALTY_RECENT("penaltyRecent", "penaltyRecent");

		private final String key;
		private final String jpql;

		Field(String key, String jpql) {
			this.key = key;
			this.jpql = jpql;
		}

		public String jpql() {
			return jpql;
		}
	}

	public static final MemberSort DEFAULT = new MemberSort(Field.NICKNAME, true);

	public static MemberSort parse(String value) {
		if (value == null || value.isBlank()) {
			return DEFAULT;
		}
		String[] parts = value.split(",", -1);
		if (parts.length > 2) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		Field field = null;
		for (Field candidate : Field.values()) {
			if (candidate.key.equals(parts[0])) {
				field = candidate;
			}
		}
		boolean ascending = true;
		if (parts.length == 2) {
			if (parts[1].equals("desc")) {
				ascending = false;
			} else if (!parts[1].equals("asc")) {
				field = null;
			}
		}
		if (field == null) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		return new MemberSort(field, ascending);
	}

	/** order by 절 조각. 같으면 u.id 오름차순. */
	public String orderBy() {
		return field.jpql + (ascending ? " asc" : " desc") + ", u.id asc";
	}
}
