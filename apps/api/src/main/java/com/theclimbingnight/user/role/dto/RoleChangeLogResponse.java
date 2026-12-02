package com.theclimbingnight.user.role.dto;

import com.theclimbingnight.user.entity.Role;
import java.time.OffsetDateTime;

/** 등급 변경 기록 한 줄. 탈퇴한 사람의 닉네임은 null이다. */
public record RoleChangeLogResponse(long id, long actorId, String actorNickname, long targetId,
		String targetNickname, Role fromRole, Role toRole, OffsetDateTime createdAt) {
}
