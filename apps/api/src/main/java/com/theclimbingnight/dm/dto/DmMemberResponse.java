package com.theclimbingnight.dm.dto;

/**
 * 탈퇴한 사용자는 nickname·avatarUrl이 null이다. active는 방에 남아 있는지로, 1:1에서는 나간 상대도 이름을 붙이려고 담기므로
 * 안 읽은 수를 셀 때는 active가 false인 멤버를 뺀다.
 */
public record DmMemberResponse(long id, String nickname, String avatarUrl, long lastReadMessageId, boolean active) {
}
