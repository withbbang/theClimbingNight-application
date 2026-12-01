package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmMediaRepository extends JpaRepository<DmMedia, Long> {

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select m from DmMedia m where m.id = :id")
	Optional<DmMedia> findByIdForUpdate(@Param("id") long id);

	/** 잠그기 전에 방·올린 사람만 읽는다. 엔티티를 영속성 컨텍스트에 올리지 않아 뒤의 잠금 읽기가 최신 값을 본다. */
	@Query("select m.roomId as roomId, m.uploaderId as uploaderId from DmMedia m where m.id = :id")
	Optional<Owner> findOwnerById(@Param("id") long id);

	interface Owner {
		Long getRoomId();

		Long getUploaderId();
	}

	/** 잠그기 전에 완료 확인에 필요한 값만 읽는다. 엔티티를 올리지 않아 뒤의 잠금 읽기가 최신 값을 본다. */
	@Query("select m.roomId as roomId, m.uploaderId as uploaderId, m.status as status, m.uploadKey as uploadKey, "
			+ "m.byteSize as byteSize from DmMedia m where m.id = :id")
	Optional<Upload> findUploadById(@Param("id") long id);

	interface Upload {
		Long getRoomId();

		Long getUploaderId();

		DmMediaStatus getStatus();

		String getUploadKey();

		Long getByteSize();
	}

	Optional<DmMedia> findByUploaderIdAndClientMessageId(long uploaderId, String clientMessageId);

	/** 올린 사람이 since 이후에 만든 행 수(하루 한도 계산용). */
	long countByUploaderIdAndCreatedAtAfter(long uploaderId, Instant since);

	/** 처리가 끝났는데 아직 메시지가 없는 사진 id(오래된 순). */
	@Query("select m.id from DmMedia m where m.status = com.theclimbingnight.dm.entity.DmMediaStatus.READY "
			+ "and m.messageId is null order by m.id")
	List<Long> findReadyUnpostedIds(Pageable pageable);

	/** 실패했는데 올린 사람에게 아직 알리지 않은 사진 id(오래된 순). */
	@Query("select m.id from DmMedia m where m.status = com.theclimbingnight.dm.entity.DmMediaStatus.FAILED "
			+ "and m.failureNotified = false order by m.id")
	List<Long> findFailedUnnotifiedIds(Pageable pageable);

	/** createdBefore보다 먼저 만들어진 해당 상태 사진 id. */
	@Query("select m.id from DmMedia m where m.status = :status and m.createdAt < :createdBefore")
	List<Long> findIdsByStatusCreatedBefore(@Param("status") DmMediaStatus status,
			@Param("createdBefore") Instant createdBefore);

	/** 올린 사람의 해당 상태 사진 id(오름차순). 엔티티를 올리지 않아 뒤의 잠금 읽기가 최신 값을 본다. */
	@Query("select m.id from DmMedia m where m.uploaderId = :uploaderId and m.status in :statuses order by m.id")
	List<Long> findIdsByUploaderIdAndStatusIn(@Param("uploaderId") long uploaderId,
			@Param("statuses") Collection<DmMediaStatus> statuses);

	/** 메시지가 가리키는 사진 id. 엔티티를 올리지 않아 뒤의 잠금 읽기가 최신 값을 본다. */
	@Query("select m.id from DmMedia m where m.messageId = :messageId")
	Optional<Long> findIdByMessageId(@Param("messageId") long messageId);
}
