package com.theclimbingnight.auth.web;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 관리자 웹의 쿠키 세션으로도 부를 수 있는 API 표시. 표시가 없으면 Authorization 헤더의 접근 토큰만 받는다. */
@Documented
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface AdminWebApi {
}
