package com.theclimbingnight.media.worker;

/** 업로드된 영상을 ffprobe로 읽은 값. width·height는 회전을 반영하기 전 첫 영상 스트림의 크기다. */
public record VideoProbe(double durationSeconds, String codec, int width, int height, boolean hasAudio) {
}
