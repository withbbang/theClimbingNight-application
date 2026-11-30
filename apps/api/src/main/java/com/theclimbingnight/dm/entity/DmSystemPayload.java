package com.theclimbingnight.dm.entity;

import java.util.List;

/** 시스템 메시지 내용. 닉네임은 보여 줄 때 붙인다. */
public record DmSystemPayload(DmSystemKind kind, Long actorId, List<Long> targetIds, String title) {
}
