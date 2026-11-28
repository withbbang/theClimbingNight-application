package com.theclimbingnight.feed.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.feed.dto.PostMediaResponse;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.MediaUrls;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class PostResponseMapperTest {

	private final PostResponseMapper mapper = new PostResponseMapper(
			new MediaUrls(new MediaProperties(true, "a", "k", "s", "in", "pub", "https://m.example", null)));

	private Post post(PostStatus status) {
		Post post = Post.draft(1L);
		ReflectionTestUtils.setField(post, "id", 5L);
		ReflectionTestUtils.setField(post, "status", status);
		ReflectionTestUtils.setField(post, "publishedAt", Instant.parse("2026-11-26T12:00:00Z"));
		return post;
	}

	private PostMedia ready(PostMedia media, Integer durationMs) {
		ReflectionTestUtils.setField(media, "id", 9L);
		media.markReady("orig/x", 720, 1280, 1000L, durationMs);
		return media;
	}

	private PostMediaResponse map(PostMedia media, PostStatus status) {
		return mapper.toResponse(post(status), "n", null, List.of(media), 1L, false).media().get(0);
	}

	@Test
	void videoMediaHasMp4AndPoster() {
		PostMediaResponse res = map(ready(PostMedia.video(5, 0, "uploads/a.mp4", "p/k"), 12000), PostStatus.VISIBLE);

		assertThat(res.type()).isEqualTo("VIDEO");
		assertThat(res.url()).isEqualTo("https://m.example/p/k/v.mp4");
		assertThat(res.posterUrl()).isEqualTo("https://m.example/p/k/d.webp");
		assertThat(res.thumbnailUrl()).isEqualTo("https://m.example/p/k/t.webp");
		assertThat(res.durationMs()).isEqualTo(12000);
	}

	@Test
	void hiddenVideoHasNoUrls() {
		PostMediaResponse res = map(ready(PostMedia.video(5, 0, "uploads/a.mp4", "p/k"), 12000), PostStatus.HIDDEN);

		assertThat(res.url()).isNull();
		assertThat(res.posterUrl()).isNull();
		assertThat(res.thumbnailUrl()).isNull();
	}

	@Test
	void imageHasNoPoster() {
		PostMediaResponse res = map(ready(PostMedia.image(5, 0, "uploads/a.jpg", "p/k"), null), PostStatus.VISIBLE);

		assertThat(res.url()).isEqualTo("https://m.example/p/k/d.webp");
		assertThat(res.posterUrl()).isNull();
		assertThat(res.durationMs()).isNull();
	}
}
