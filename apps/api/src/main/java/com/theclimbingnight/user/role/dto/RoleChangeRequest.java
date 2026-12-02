package com.theclimbingnight.user.role.dto;

import com.theclimbingnight.user.entity.Role;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;

public record RoleChangeRequest(@NotNull Role role) {

	/** 운영진이 바꿀 수 있는 등급은 ADMIN·MEMBER뿐이다. 자격 해제(USER)는 DELETE /members/{userId}로 한다. null은 @NotNull이 거른다. */
	@AssertTrue(message = "등급은 ADMIN 또는 MEMBER여야 합니다.")
	public boolean isAssignable() {
		return role == null || role == Role.ADMIN || role == Role.MEMBER;
	}
}
