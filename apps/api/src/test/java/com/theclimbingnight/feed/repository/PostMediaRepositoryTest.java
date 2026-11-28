package com.theclimbingnight.feed.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class PostMediaRepositoryTest {

	@Autowired PostMediaRepository media;
	@Autowired PostRepository posts;
	@Autowired UserRepository users;
	@Autowired EntityManager em;

	private int seq;

	private long postOf(long authorId, boolean published, boolean deleted) {
		Post post = Post.draft(authorId);
		if (published) {
			post.publish("본문");
		}
		if (deleted) {
			post.softDelete(Instant.now());
		}
		return posts.saveAndFlush(post).getId();
	}

	private void video(long postId, int count) {
		for (int i = 0; i < count; i++) {
			media.saveAndFlush(PostMedia.video(postId, seq, "uploads/v" + seq + ".mp4", "p/v" + seq++));
		}
	}

	@Test
	void countRecentPublishedVideosSkipsDrafts() {
		// given
		long author = users.saveAndFlush(User.create("작성자")).getId();
		video(postOf(author, false, false), 3);
		video(postOf(author, true, false), 2);
		video(postOf(author, true, true), 1);
		long old = postOf(author, true, false);
		video(old, 1);
		PostMedia image = media.saveAndFlush(PostMedia.image(old, 99, "uploads/i.jpg", "p/i"));
		PostMedia oldVideo = media.findAllByPostIdOrderBySortOrder(old).stream()
				.filter(m -> m.getType() == com.theclimbingnight.feed.entity.MediaType.VIDEO).findFirst().orElseThrow();
		em.createNativeQuery("update post_media set created_at = dateadd(HOUR, -25, created_at) where id = ?")
				.setParameter(1, oldVideo.getId()).executeUpdate();
		em.clear();

		// when
		long count = media.countRecentPublishedVideos(author, Instant.now().minus(24, ChronoUnit.HOURS));

		// then
		assertThat(count).isEqualTo(3);
		assertThat(image.getId()).isNotNull();
	}
}
