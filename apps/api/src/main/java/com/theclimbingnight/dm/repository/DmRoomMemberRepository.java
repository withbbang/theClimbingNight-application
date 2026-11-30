package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmRoomMember;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DmRoomMemberRepository extends JpaRepository<DmRoomMember, DmRoomMember.Key> {

	Optional<DmRoomMember> findByRoomIdAndUserId(long roomId, long userId);

	/** 나간 멤버도 포함한다. */
	List<DmRoomMember> findAllByRoomId(long roomId);

	/** 여러 방의 멤버 전체(나간 멤버 포함). */
	List<DmRoomMember> findAllByRoomIdIn(Collection<Long> roomIds);

	/** 한 사용자의 여러 방 멤버 행. */
	List<DmRoomMember> findAllByUserIdAndRoomIdIn(long userId, Collection<Long> roomIds);
}
