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

	/** 하루 상한용. 초안이 아닌 글(지운 글 포함)의 영상을 글을 게시한 시각으로 센다. 초안을 만든 시각으로 세면 오래 둔 초안을 나중에 게시해 상한을 넘길 수 있다. */
	@Query("""
			select count(m) from PostMedia m, Post p
			where m.postId = p.id and m.type = com.theclimbingnight.feed.entity.MediaType.VIDEO
			and p.submittedAt >= :since and p.authorId = :authorId
			and p.status <> com.theclimbingnight.feed.entity.PostStatus.DRAFT
			""")
	long countRecentPublishedVideos(@Param("authorId") long authorId, @Param("since") Instant since);
}
