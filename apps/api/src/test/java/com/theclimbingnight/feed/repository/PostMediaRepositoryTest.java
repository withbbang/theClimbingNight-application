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

	private long postOf(long authorId, Instant submittedAt, boolean deleted) {
		Post post = Post.draft(authorId);
		if (submittedAt != null) {
			post.publish("본문", submittedAt);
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
	void countRecentPublishedVideosSkipsDraftsAndOldPublishes() {
		// given
		Instant now = Instant.now();
		long author = users.saveAndFlush(User.create("작성자")).getId();
		video(postOf(author, null, false), 3);
		video(postOf(author, now.minus(1, ChronoUnit.HOURS), false), 2);
		video(postOf(author, now.minus(2, ChronoUnit.HOURS), true), 1);
		long old = postOf(author, now.minus(25, ChronoUnit.HOURS), false);
		video(old, 1);
		media.saveAndFlush(PostMedia.image(postOf(author, now, false), 0, "uploads/i.jpg", "p/i"));
		em.clear();

		// when
		long count = media.countRecentPublishedVideos(author, now.minus(24, ChronoUnit.HOURS));

		// then
		assertThat(count).isEqualTo(3);
	}

	@Test
	void 오래전에_만든_초안을_방금_게시하면_센다() {
		// given: 25시간 전에 만든 초안을 1시간 전에 게시
		Instant now = Instant.now();
		long author = users.saveAndFlush(User.create("작성자")).getId();
		long post = postOf(author, now.minus(1, ChronoUnit.HOURS), false);
		video(post, 2);
		em.createNativeQuery("update post_media set created_at = dateadd(HOUR, -25, created_at) where post_id = ?")
				.setParameter(1, post).executeUpdate();
		em.createNativeQuery("update posts set created_at = dateadd(HOUR, -25, created_at) where id = ?")
				.setParameter(1, post).executeUpdate();
		em.clear();

		// when
		long count = media.countRecentPublishedVideos(author, now.minus(24, ChronoUnit.HOURS));

		// then
		assertThat(count).isEqualTo(2);
	}
}
