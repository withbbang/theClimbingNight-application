package com.theclimbingnight.dm.repository;

/** 방별 안 읽은 수(최대 100). 0인 방은 결과에 없다. */
public interface DmUnreadCount {

	long getRoomId();

	long getCount();
}
