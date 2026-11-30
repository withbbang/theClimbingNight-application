package com.theclimbingnight.dm.dto;

/** 탈퇴한 사용자는 nickname·avatarUrl이 null이다. 문구는 앱이 붙인다. */
public record DmSenderResponse(long id, String nickname, String avatarUrl) {
}
