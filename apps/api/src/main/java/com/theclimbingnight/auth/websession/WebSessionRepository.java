package com.theclimbingnight.auth.websession;

import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WebSessionRepository extends JpaRepository<WebSession, Long> {

	Optional<WebSession> findByTokenHash(String tokenHash);

	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.userId = :userId")
	void deleteAllByUserId(@Param("userId") long userId);

	/** 마지막 사용이 idleBefore 이전이거나 만든 시각이 createdBefore 이전인 세션을 지운다. */
	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.lastUsedAt <= :idleBefore or s.createdAt <= :createdBefore")
	int deleteExpired(@Param("idleBefore") Instant idleBefore, @Param("createdBefore") Instant createdBefore);
}
