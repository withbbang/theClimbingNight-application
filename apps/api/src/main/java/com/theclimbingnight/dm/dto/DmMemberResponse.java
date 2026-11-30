package com.theclimbingnight.dm.dto;

/** 탈퇴한 사용자는 nickname·avatarUrl이 null이다. */
public record DmMemberResponse(long id, String nickname, String avatarUrl, long lastReadMessageId) {
}
