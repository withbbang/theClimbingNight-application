package com.theclimbingnight.user.repository;

import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.entity.UserStatus;
import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, Long> {

	boolean existsByNicknameIgnoreCase(String nickname);

	long countByRoleAndStatus(Role role, UserStatus status);

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from User u where u.id = :id")
	Optional<User> findByIdForUpdate(@Param("id") long id);

	/**
	 * 활성 ADMIN 전부와 대상 사용자 행을 id 오름차순으로 쓰기 잠금(MySQL {@code FOR UPDATE})한다. 운영진 수를 판정하는
	 * 쓰기(등급 변경·탈퇴)는 반드시 이것으로 잠근다.
	 */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("""
			select u from User u
			where (u.role = com.theclimbingnight.user.entity.Role.ADMIN
			       and u.status = com.theclimbingnight.user.entity.UserStatus.ACTIVE)
			   or u.id = :userId
			order by u.id asc
			""")
	List<User> findActiveAdminsAndUserForUpdate(@Param("userId") long userId);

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
