package com.theclimbingnight.user.repository;

import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.entity.UserStatus;
import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, Long> {

	boolean existsByNicknameIgnoreCase(String nickname);

	long countByRoleAndStatus(Role role, UserStatus status);

	/** 역할만 읽는다. 잠그기 전에 엔티티를 영속성 컨텍스트에 올리지 않으려고 쓴다. */
	@Query("select u.role from User u where u.id = :id")
	Optional<Role> findRoleById(@Param("id") long id);

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from User u where u.id = :id")
	Optional<User> findByIdForUpdate(@Param("id") long id);

	/**
	 * 활성 ADMIN 전부와 대상 사용자 행을 id 오름차순으로 쓰기 잠금(MySQL {@code FOR UPDATE})한다. 운영진 수를 판정하는
	 * 쓰기(등급 변경·탈퇴)는 반드시 이것으로 잠근다.
	 * <p>
	 * {@code (role=ADMIN and status=ACTIVE) or id=?} 한 문장으로 잠그면 OR 조건이라 MySQL이 PK 전체 스캔을 골라 읽은 모든
	 * 행을 잠글 수 있다. 그래서 잠금 없이 운영진 id를 {@code (role, status)} 인덱스로 읽고, 대상 id와 합쳐 PK로만 잠근다. 잠금은
	 * 여전히 한 문장, id 오름차순이다. 다만 탈퇴의 재판정 경로는 대상 행을 먼저 잠근 뒤 이 전체 잠금을 잡을 수 있어(UserService.withdraw)
	 * 그 경우에는 순서가 어긋나 DB 데드락이 날 수 있다(드묾). id를 읽은 뒤 잠그기 전에 바뀐 행은 잠근 행의
	 * 현재 값으로 다시 판정하므로(호출자가 활성 ADMIN 여부를 거른다), 그 사이 새로 운영진이 된 사람만 빠질 수 있고 이는 거절 쪽으로만
	 * 틀린다.
	 */
	default List<User> findActiveAdminsAndUserForUpdate(long userId) {
		Set<Long> ids = new TreeSet<>(findActiveAdminIds());
		ids.add(userId);
		return findAllByIdForUpdate(ids);
	}

	/** 활성 ADMIN의 id를 잠금 없이 id 오름차순으로 읽는다. {@code idx_users_role_status}를 탄다. */
	@Query("""
			select u.id from User u
			where u.role = com.theclimbingnight.user.entity.Role.ADMIN
			  and u.status = com.theclimbingnight.user.entity.UserStatus.ACTIVE
			order by u.id asc
			""")
	List<Long> findActiveAdminIds();

	/** 사용자 행을 PK로 id 오름차순 쓰기 잠금(MySQL {@code FOR UPDATE})한다. */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from User u where u.id in :ids order by u.id asc")
	List<User> findAllByIdForUpdate(@Param("ids") Collection<Long> ids);

	/**
	 * 사용자 행을 id 오름차순으로 공유 잠금(MySQL {@code FOR SHARE})한다. 좋아요·댓글처럼 users를 외래키로 참조하는 행을
	 * 게시물 행 잠금 뒤에 넣을 때 먼저 부른다. 탈퇴(사용자 → 게시물)와 잠금 순서를 맞춰 교착을 막는다.
	 */
	@Lock(LockModeType.PESSIMISTIC_READ)
	@Query("select u from User u where u.id in :ids order by u.id asc")
	List<User> findAllByIdForShare(@Param("ids") Collection<Long> ids);

	/**
	 * 닉네임 앞부분이 일치하는 활성 사용자를 닉네임 오름차순으로 찾는다. 나와 어느 쪽이든 차단 관계인 사용자는 뺀다.
	 * {@code escapedPrefix}는 LIKE 와일드카드를 {@code !}로 이스케이프하고 끝에 {@code %}를 붙인 값이다.
	 */
	@Query("""
			select u from User u
			where u.status = com.theclimbingnight.user.entity.UserStatus.ACTIVE
			  and u.nickname like :escapedPrefix escape '!'
			  and u.id <> :viewerId
			  and not exists (
			       select 1 from UserBlock b
			       where (b.blockerId = :viewerId and b.blockedId = u.id)
			          or (b.blockerId = u.id and b.blockedId = :viewerId))
			order by u.nickname asc
			""")
	List<User> searchByNicknamePrefix(@Param("escapedPrefix") String escapedPrefix, @Param("viewerId") long viewerId,
			Pageable pageable);
}
