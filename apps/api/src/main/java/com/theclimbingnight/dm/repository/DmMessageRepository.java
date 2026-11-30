package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmMessage;
import jakarta.persistence.LockModeType;
import java.util.Collection;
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

	/**
	 * 안 읽은 수(방마다 최대 100). 내 글·시스템 메시지·삭제·숨김·내가 차단한 사람의 글은 세지 않는다. afterId는 배타적이다.
	 * blockedSenderIds가 비면 안 되므로 호출하는 쪽이 -1 같은 자리표시 값을 넣는다.
	 */
	@Query(value = "SELECT COUNT(*) FROM (SELECT 1 FROM dm_messages WHERE room_id = :roomId AND id > :afterId "
			+ "AND sender_id <> :viewerId AND type <> 'SYSTEM' AND deleted_at IS NULL AND status = 'VISIBLE' "
			+ "AND sender_id NOT IN (:blockedSenderIds) LIMIT 100) t", nativeQuery = true)
	int countUnread(@Param("roomId") long roomId, @Param("afterId") long afterId, @Param("viewerId") long viewerId,
			@Param("blockedSenderIds") Collection<Long> blockedSenderIds);

	/** 운영진 맥락의 앞쪽(최신 → 오래된 순). 신고자가 볼 수 있던 범위(visibleFrom 초과)만. */
	@Query("select m from DmMessage m where m.roomId = :roomId and m.id > :visibleFrom and m.id < :messageId "
			+ "order by m.id desc")
	List<DmMessage> findContextBefore(@Param("roomId") long roomId, @Param("visibleFrom") long visibleFrom,
			@Param("messageId") long messageId, Pageable pageable);

	/** 운영진 맥락의 뒤쪽(오래된 → 최신 순). maxId는 포함 경계라 나간 신고자는 leftMessageId, 아니면 Long.MAX_VALUE를 준다. */
	@Query("select m from DmMessage m where m.roomId = :roomId and m.id > :messageId and m.id > :visibleFrom "
			+ "and m.id <= :maxId order by m.id asc")
	List<DmMessage> findContextAfter(@Param("roomId") long roomId, @Param("visibleFrom") long visibleFrom,
			@Param("messageId") long messageId, @Param("maxId") long maxId, Pageable pageable);
}
