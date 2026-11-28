package com.theclimbingnight.media.worker;

/** 다시 시도해도 결과가 같은 입력(영상 스트림 없음, 지원하지 않는 코덱, 너무 긴 영상 등). 작업을 재시도 없이 실패로 끝낸다. */
public class UnprocessableMediaException extends RuntimeException {

	public UnprocessableMediaException(String message) {
		super(message);
	}
}
