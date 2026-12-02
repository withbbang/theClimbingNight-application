package com.theclimbingnight.auth.websession;

import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WebSessionRepository extends JpaRepository<WebSession, Long> {

	Optional<WebSession> findByTokenHash(String tokenHash);

	/*
	 * 아래 세 쿼리는 엔티티 단위 DELETE/UPDATE와 달리 영향 행 수를 검사하지 않는다. 다른 요청이 같은 행을 먼저 지웠어도
	 * StaleStateException(500)이 나지 않는다. clearAutomatically는 쓰지 않는다: 서비스는 이 쿼리 뒤에 읽어 둔 세션
	 * 인스턴스를 다시 읽지 않고, 그 인스턴스를 바꾸지도 않으므로 커밋 때 낡은 값이 저장될 일이 없다.
	 */

	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.id = :id")
	int deleteByIdIfExists(@Param("id") long id);

	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.tokenHash = :tokenHash")
	int deleteByTokenHashIfExists(@Param("tokenHash") String tokenHash);

	/** 마지막 사용이 threshold보다 이전일 때만 now로 갱신한다. 갱신한 행 수를 돌려준다. */
	@Modifying(flushAutomatically = true)
	@Query("update WebSession s set s.lastUsedAt = :now where s.id = :id and s.lastUsedAt < :threshold")
	int touch(@Param("id") long id, @Param("now") Instant now, @Param("threshold") Instant threshold);

	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.userId = :userId")
	void deleteAllByUserId(@Param("userId") long userId);

	/** 마지막 사용이 idleBefore 이전이거나 만든 시각이 createdBefore 이전인 세션을 지운다. */
	@Modifying(flushAutomatically = true)
	@Query("delete from WebSession s where s.lastUsedAt <= :idleBefore or s.createdAt <= :createdBefore")
	int deleteExpired(@Param("idleBefore") Instant idleBefore, @Param("createdBefore") Instant createdBefore);
}
