package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmMessage;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmMessageRepository extends JpaRepository<DmMessage, Long> {

	Optional<DmMessage> findBySenderIdAndClientMessageId(long senderId, String clientMessageId);

	/** 신고·삭제처럼 메시지 한 건만 바꾸는 흐름용. 메시지 행만 잠근다. */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select m from DmMessage m where m.id = :id")
	Optional<DmMessage> findByIdForUpdate(@Param("id") long id);

	/** 이전 메시지(최신 → 오래된 순). visibleFrom은 배타적 경계라 그 id보다 큰 것만 본다. */
	@Query("select m from DmMessage m where m.roomId = :roomId and m.id > :visibleFrom and m.id < :beforeId "
			+ "order by m.id desc")
	List<DmMessage> findPageBefore(@Param("roomId") long roomId, @Param("visibleFrom") long visibleFrom,
			@Param("beforeId") long beforeId, Pageable pageable);

	/** 이후 메시지(오래된 → 최신 순). */
	@Query("select m from DmMessage m where m.roomId = :roomId and m.id > :visibleFrom and m.id > :afterId "
			+ "order by m.id asc")
	List<DmMessage> findPageAfter(@Param("roomId") long roomId, @Param("visibleFrom") long visibleFrom,
			@Param("afterId") long afterId, Pageable pageable);
}
