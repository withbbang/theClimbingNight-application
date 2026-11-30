package com.theclimbingnight.user.dto;

/** 사용자 찾기 결과 한 줄. */
public record UserSearchResponse(long id, String nickname, String avatarUrl) {
}
