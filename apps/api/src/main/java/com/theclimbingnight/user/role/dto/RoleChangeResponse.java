package com.theclimbingnight.user.role.dto;

import com.theclimbingnight.user.entity.Role;

public record RoleChangeResponse(long userId, Role role) {
}
