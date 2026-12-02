package com.theclimbingnight.membership.dto;

import java.math.BigDecimal;

/** 기간 안 참석 수와 공통 분모(기록이 끝난 열린 벙 수). 분모가 0이면 rate는 null. 명부 연결이 없으면 attended는 0. */
public record MemberAttendance(long attended, long total, BigDecimal rate) {
}
