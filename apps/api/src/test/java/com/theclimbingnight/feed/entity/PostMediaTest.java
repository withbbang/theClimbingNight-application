package com.theclimbingnight.feed.entity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PostMediaTest {

	@Test
	void videoPublicKeysIncludeMp4() {
		PostMedia video = PostMedia.video(1L, 0, "uploads/a.mp4", "p/k");
		PostMedia image = PostMedia.image(1L, 1, "uploads/a.jpg", "p/k");

		assertThat(video.getType()).isEqualTo(MediaType.VIDEO);
		assertThat(video.videoKey()).isEqualTo("p/k/v.mp4");
		assertThat(video.publicKeys()).containsExactly("p/k/v.mp4", "p/k/d.webp", "p/k/t.webp");
		assertThat(image.publicKeys()).containsExactly("p/k/d.webp", "p/k/t.webp");
	}

	@Test
	void 다른_폴더의_키도_같은_순서로_만든다() {
		// given
		PostMedia video = PostMedia.video(1L, 0, "uploads/a.mp4", "p/k");

		// when / then
		assertThat(video.publicKeysAt("p/new")).containsExactly("p/new/v.mp4", "p/new/d.webp", "p/new/t.webp");
		assertThat(video.isVideo()).isTrue();
		assertThat(PostMedia.image(1L, 1, "uploads/a.jpg", "p/k").isVideo()).isFalse();
	}
}
