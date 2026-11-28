package com.theclimbingnight.media.worker;

import java.nio.file.Path;

/** width·height·durationMs는 변환된 v.mp4를 ffprobe로 읽은 값이다. poster는 긴 변 1080px, thumb은 480px WebP. */
public record TranscodedVideo(Path video, Path poster, Path thumb, int width, int height, int durationMs) {
}
