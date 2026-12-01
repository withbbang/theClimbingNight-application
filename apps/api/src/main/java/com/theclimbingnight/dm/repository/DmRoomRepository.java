package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmRoom;
import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmRoomRepository extends JpaRepository<DmRoom, Long> {

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select r from DmRoom r where r.id = :id")
	Optional<DmRoom> findByIdForUpdate(@Param("id") long id);

	/** 1:1 방의 "작은ID:큰ID"(단체방·없는 방은 빈 값). 엔티티를 올리지 않아 뒤의 잠금 읽기가 최신 값을 본다. */
	@Query("select r.directKey from DmRoom r where r.id = :id and r.directKey is not null")
	Optional<String> findDirectKeyById(@Param("id") long id);

	Optional<DmRoom> findByDirectKey(String directKey);

	/**
	 * 내 대화 목록. 내가 활성 멤버이고 보이는 메시지가 있는 방(last_message_id가 visibleFrom보다 큰 방)만,
	 * 최근 메시지 순. excludedDirectKeys에는 내가 차단한 상대와의 1:1 키를 주며, 비면 안 되므로 호출하는 쪽이
	 * 자리표시 값을 넣는다.
	 */
	@Query("select r from DmRoom r, DmRoomMember m where m.roomId = r.id and m.userId = :me and m.leftAt is null "
			+ "and r.lastMessageId > m.visibleFromMessageId and r.lastMessageId < :beforeId "
			+ "and coalesce(r.directKey, '') not in :excludedDirectKeys order by r.lastMessageId desc")
	List<DmRoom> findListedRooms(@Param("me") long me, @Param("beforeId") long beforeId,
			@Param("excludedDirectKeys") Collection<String> excludedDirectKeys, Pageable pageable);
}
