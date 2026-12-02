package com.theclimbingnight.auth.websession.dto;

import java.time.OffsetDateTime;

/** 관리자 웹 로그인 코드. {@code code}는 하이픈 없는 8자이고, 화면에서 끊어 보여주는 건 앱이 한다. {@code expiresInSeconds}는 코드 수명이라, 앱이 기기 시계와 무관하게 받은 시각부터 센다. */
public record WebLoginCodeResponse(String code, OffsetDateTime expiresAt, long expiresInSeconds) {
}
