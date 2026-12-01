package com.theclimbingnight.dm.dto;

/** messageId는 게시기가 메시지를 만든 뒤에 채워진다. image는 메시지가 보이고 사진이 READY일 때만 있다. */
public record DmImageStatusResponse(long mediaId, String status, Long messageId, DmImageResponse image) {
}
