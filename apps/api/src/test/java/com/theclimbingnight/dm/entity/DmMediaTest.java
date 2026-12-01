package com.theclimbingnight.dm.entity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class DmMediaTest {

	private static DmMedia media() {
		return DmMedia.start(1L, 2L, "11111111-1111-1111-1111-111111111111", "uploads/a.jpg", "dm/a/l.webp",
				"dm/a/s.webp", 1234L);
	}

	@Test
	void start는_UPLOADING이고_알림과_메시지가_비어_있다() {
		DmMedia media = media();

		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.UPLOADING);
		assertThat(media.isFailureNotified()).isFalse();
		assertThat(media.getMessageId()).isNull();
		assertThat(media.getLargeKey()).isEqualTo("dm/a/l.webp");
		assertThat(media.getByteSize()).isEqualTo(1234L);
	}

	@Test
	void markReady는_크기를_기록한다() {
		DmMedia media = media();

		media.markProcessing();
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.PROCESSING);
		media.markReady(1080, 720);

		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(media.getWidth()).isEqualTo(1080);
		assertThat(media.getHeight()).isEqualTo(720);
	}

	@Test
	void 실패_알림_메시지_연결_원본_경로를_기록한다() {
		DmMedia media = media();

		media.markFailed();
		media.markFailureNotified();
		media.attachMessage(9L);
		media.recordOriginal("dm/2026/12/1.jpg");
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.FAILED);
		assertThat(media.isFailureNotified()).isTrue();
		assertThat(media.getMessageId()).isEqualTo(9L);
		assertThat(media.getOriginalPath()).isEqualTo("dm/2026/12/1.jpg");

		media.clearOriginal();
		media.markRemoved();
		assertThat(media.getOriginalPath()).isNull();
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.REMOVED);
	}
}
