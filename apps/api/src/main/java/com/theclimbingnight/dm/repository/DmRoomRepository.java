package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmRoom;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmRoomRepository extends JpaRepository<DmRoom, Long> {

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select r from DmRoom r where r.id = :id")
	Optional<DmRoom> findByIdForUpdate(@Param("id") long id);

	Optional<DmRoom> findByDirectKey(String directKey);
}
