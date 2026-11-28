package com.theclimbingnight.feed.repository;

import com.theclimbingnight.feed.entity.PostMedia;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PostMediaRepository extends JpaRepository<PostMedia, Long> {

	List<PostMedia> findAllByPostIdOrderBySortOrder(long postId);

	List<PostMedia> findAllByPostIdInOrderBySortOrder(Collection<Long> postIds);

	/** 하루 상한용. 초안이 아닌 글(지운 글 포함)의 영상만 센다. */
	@Query("""
			select count(m) from PostMedia m, Post p
			where m.postId = p.id and m.type = com.theclimbingnight.feed.entity.MediaType.VIDEO
			and m.createdAt >= :since and p.authorId = :authorId
			and p.status <> com.theclimbingnight.feed.entity.PostStatus.DRAFT
			""")
	long countRecentPublishedVideos(@Param("authorId") long authorId, @Param("since") Instant since);
}
