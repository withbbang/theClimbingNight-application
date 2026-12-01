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

	/** 안 읽은 수로 세는 메시지(방 멤버 행 r 기준). 두 하위 쿼리가 같은 조건을 써야 상한이 맞는다. */
	String UNREAD_MESSAGE = "m.room_id = r.room_id "
			+ "AND m.id > GREATEST(r.last_read_message_id, r.visible_from_message_id) "
			+ "AND m.sender_id <> :viewerId AND m.type <> 'SYSTEM' AND m.deleted_at IS NULL AND m.status = 'VISIBLE' "
			+ "AND m.sender_id NOT IN (:blockedSenderIds)";

	/**
	 * 방별 안 읽은 수(방마다 최대 100, 0인 방은 결과에 없다). 내가 활성 멤버인 방만 센다.
	 * 내 글·시스템 메시지·삭제·숨김·내가 차단한 사람의 글은 세지 않고, 읽은 곳과 보이기 시작한 곳 중 큰 id 뒤만 센다.
	 * 100번째 메시지가 있으면 세지 않고 100이다. 그 하위 쿼리는 (room_id, id) 인덱스 순서로 읽다 100개째에서 멈추고,
	 * 없을 때만 COUNT하니(100개 미만) 방마다 읽는 행이 안 읽은 글 수에 비례해 늘지 않는다.
	 * ORDER BY에 room_id를 넣어야 MySQL이 (room_id, id) 인덱스를 탄다. id만 쓰면 PRIMARY 순서로 테이블 전체를 읽는다
	 * (MySQL 8.4 실측: 2만 건 방 + 99건 방에서 읽은 행 40402 → 302). H2(MySQL 모드)가 LATERAL과 바깥 열을 참조하는
	 * 파생 테이블을 지원하지 않아 상관 스칼라 하위 쿼리로 쓴다.
	 * blockedSenderIds가 비면 안 되므로 호출하는 쪽이 -1 같은 자리표시 값을 넣는다.
	 */
	@Query(value = "SELECT t.room_id AS roomId, t.unread AS count FROM ("
			+ "SELECT r.room_id, CASE WHEN (SELECT m.id FROM dm_messages m WHERE " + UNREAD_MESSAGE
			+ " ORDER BY m.room_id, m.id LIMIT 1 OFFSET 99) IS NOT NULL THEN 100 "
			+ "ELSE (SELECT COUNT(*) FROM dm_messages m WHERE " + UNREAD_MESSAGE + ") END AS unread "
			+ "FROM dm_room_members r WHERE r.user_id = :viewerId AND r.left_at IS NULL AND r.room_id IN (:roomIds)"
			+ ") t WHERE t.unread > 0", nativeQuery = true)
	List<DmUnreadCount> countUnreadByRoom(@Param("viewerId") long viewerId, @Param("roomIds") Collection<Long> roomIds,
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
