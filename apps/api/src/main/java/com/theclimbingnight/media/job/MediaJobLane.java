package com.theclimbingnight.media.job;

/** 작업 줄. 영상 변환은 오래 걸려 사진·정리 작업(MAIN)을 막지 않도록 따로 처리한다. */
public enum MediaJobLane {
	MAIN, VIDEO
}
