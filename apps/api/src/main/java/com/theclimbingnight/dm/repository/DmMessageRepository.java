package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmMessage;
import jakarta.persistence.LockModeType;
import java.util.Optional;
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
}
