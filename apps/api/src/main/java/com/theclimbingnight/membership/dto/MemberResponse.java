package com.theclimbingnight.membership.dto;

import com.theclimbingnight.user.entity.Role;
import java.time.OffsetDateTime;

/**
 * 동호회원 목록 한 줄. 명부에 연결되지 않은 회원(예: 명부 없는 ADMIN)은 rosterMemberId·somoimNickname이 null이고
 * 참석 0, 블랙리스트 0/0이다. joinedAt은 앱 가입 시각(KST 오프셋).
 */
public record MemberResponse(long userId, String nickname, Role role, Long rosterMemberId, String somoimNickname,
		OffsetDateTime joinedAt, MemberAttendance attendance, MemberPenalties penalties) {
}
