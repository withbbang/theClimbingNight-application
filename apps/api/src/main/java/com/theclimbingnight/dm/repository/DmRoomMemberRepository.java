package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmRoomMember;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DmRoomMemberRepository extends JpaRepository<DmRoomMember, DmRoomMember.Key> {

	Optional<DmRoomMember> findByRoomIdAndUserId(long roomId, long userId);
}
