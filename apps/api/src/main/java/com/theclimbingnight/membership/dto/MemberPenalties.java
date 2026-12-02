package com.theclimbingnight.membership.dto;

/** 취소되지 않은 블랙리스트 누적 수와 최근 3개월 수. */
public record MemberPenalties(long total, long recent) {
}
