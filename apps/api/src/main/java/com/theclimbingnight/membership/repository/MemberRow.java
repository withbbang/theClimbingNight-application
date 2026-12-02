package com.theclimbingnight.membership.repository;

import com.theclimbingnight.user.entity.Role;
import java.time.Instant;

/** 회원 표 한 줄의 DB 집계 결과. 명부 연결이 없으면 rosterMemberId·somoimNickname은 null, 수는 0. */
public record MemberRow(long userId, String nickname, Role role, Long rosterMemberId, String somoimNickname,
		Instant createdAt, long attended, long penaltyTotal, long penaltyRecent) {
}
