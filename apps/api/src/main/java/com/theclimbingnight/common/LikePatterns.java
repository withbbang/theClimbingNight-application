package com.theclimbingnight.common;

/**
 * LIKE 검색어 이스케이프. 쿼리에는 {@code escape '!'}를 붙인다.
 * MySQL에서 {@code '\'}는 문자열 리터럴 안에서 이스케이프로 읽혀 쓰지 않는다. 이 규칙이면 {@code \}도 글자 그대로 찾는다.
 */
public final class LikePatterns {

	private LikePatterns() {
	}

	/** 와일드카드(`%`, `_`)와 이스케이프 문자 `!`를 글자 그대로 찾도록 이스케이프한다. null은 null. */
	public static String escape(String value) {
		if (value == null) {
			return null;
		}
		return value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
	}
}
