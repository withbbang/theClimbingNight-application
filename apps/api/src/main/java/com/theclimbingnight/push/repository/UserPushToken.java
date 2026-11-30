package com.theclimbingnight.push.repository;

/** 사용자와 그 사용자의 푸시 토큰 한 개. 토큰 원문이 들어 있어 toString에서 뺀다. */
public record UserPushToken(long userId, String token) {

	@Override
	public String toString() {
		return "UserPushToken[userId=" + userId + "]";
	}
}
