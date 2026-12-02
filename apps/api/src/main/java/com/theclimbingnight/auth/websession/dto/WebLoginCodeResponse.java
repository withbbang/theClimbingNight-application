package com.theclimbingnight.auth.websession.dto;

import java.time.OffsetDateTime;

/** 관리자 웹 로그인 코드. {@code code}는 하이픈 없는 8자이고, 화면에서 끊어 보여주는 건 앱이 한다. */
public record WebLoginCodeResponse(String code, OffsetDateTime expiresAt) {
}
