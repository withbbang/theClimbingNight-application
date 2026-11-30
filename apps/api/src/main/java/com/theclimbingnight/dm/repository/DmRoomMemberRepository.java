package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmRoomMember;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmRoomMemberRepository extends JpaRepository<DmRoomMember, DmRoomMember.Key> {

	Optional<DmRoomMember> findByRoomIdAndUserId(long roomId, long userId);

	/** 나간 멤버도 포함한다. */
	List<DmRoomMember> findAllByRoomId(long roomId);

	/** 여러 방의 멤버 전체(나간 멤버 포함). */
	List<DmRoomMember> findAllByRoomIdIn(Collection<Long> roomIds);

	/** 한 사용자의 여러 방 멤버 행. */
	List<DmRoomMember> findAllByUserIdAndRoomIdIn(long userId, Collection<Long> roomIds);

	/** 한 사용자가 활성 멤버인 방 id를 오름차순으로. */
	@Query("select m.roomId from DmRoomMember m where m.userId = :u and m.leftAt is null order by m.roomId asc")
	List<Long> findActiveRoomIdsByUserId(@Param("u") long userId);

	/**
	 * 새 메시지 푸시를 받을 사람. 활성 멤버, 보낸 사람 아님, 방 알림 켬, 사용자 ACTIVE, DM 알림 켬(설정 행이 없으면 켬),
	 * 보낸 사람을 차단하지 않음.
	 */
	@Query("select m.userId from DmRoomMember m join User u on u.id = m.userId "
			+ "left join NotificationSetting s on s.userId = u.id "
			+ "where m.roomId = :r and m.userId <> :sender and m.leftAt is null and m.muted = false "
			+ "and u.status = com.theclimbingnight.user.entity.UserStatus.ACTIVE and (s.userId is null or s.dm = true) "
			+ "and not exists (select 1 from UserBlock b where b.blockerId = m.userId and b.blockedId = :sender) "
			+ "order by m.userId")
	List<Long> findPushRecipientIds(@Param("r") long roomId, @Param("sender") long senderId);

	/** 읽은 곳을 앞으로만 옮긴다(동시 요청에도 뒤로 가지 않는다). 옮겼으면 1, 아니면 0. */
	@Modifying(flushAutomatically = true)
	@Query("update DmRoomMember m set m.lastReadMessageId = :v where m.roomId = :r and m.userId = :u "
			+ "and m.lastReadMessageId < :v")
	int advanceLastRead(@Param("r") long roomId, @Param("u") long userId, @Param("v") long lastReadMessageId);

	/** 알림 설정 열만 바꾼다(나가기 등 다른 열을 덮어쓰지 않는다). 활성 멤버만. 바꾼 행 수를 돌려준다. */
	@Modifying(flushAutomatically = true)
	@Query("update DmRoomMember m set m.muted = :muted where m.roomId = :r and m.userId = :u and m.leftAt is null")
	int updateMuted(@Param("r") long roomId, @Param("u") long userId, @Param("muted") boolean muted);
}
