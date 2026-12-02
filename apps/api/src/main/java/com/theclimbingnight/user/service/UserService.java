package com.theclimbingnight.user.service;

import com.theclimbingnight.auth.repository.AuthIdentityRepository;
import com.theclimbingnight.auth.repository.RefreshTokenRepository;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ConstraintViolations;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.dto.UserResponse;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.entity.UserStatus;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class UserService {

	private static final String CONSTRAINT_NICKNAME = "uk_users_nickname";

	private final UserRepository userRepository;
	private final AuthIdentityRepository authIdentityRepository;
	private final RefreshTokenRepository refreshTokenRepository;
	private final NicknamePolicy nicknamePolicy;
	private final ApplicationEventPublisher eventPublisher;
	private final Clock clock;

	public UserService(UserRepository userRepository, AuthIdentityRepository authIdentityRepository,
			RefreshTokenRepository refreshTokenRepository, NicknamePolicy nicknamePolicy,
			ApplicationEventPublisher eventPublisher, Clock clock) {
		this.userRepository = userRepository;
		this.authIdentityRepository = authIdentityRepository;
		this.refreshTokenRepository = refreshTokenRepository;
		this.nicknamePolicy = nicknamePolicy;
		this.eventPublisher = eventPublisher;
		this.clock = clock;
	}

	public UserResponse getMe(long userId) {
		return UserResponse.from(findActive(userId));
	}

	@Transactional
	public UserResponse changeNickname(long userId, String rawNickname) {
		String nickname = nicknamePolicy.normalize(rawNickname);
		User user = findActive(userId);
		// 내 현재 닉네임과 대소문자 무시로 같으면 충돌로 보지 않는다. (대소문자만 바꾸는 변경 허용)
		boolean sameAsMine = nickname.equalsIgnoreCase(user.getNickname());
		if (!sameAsMine && userRepository.existsByNicknameIgnoreCase(nickname)) {
			throw new BusinessException(ErrorCode.USER_NICKNAME_TAKEN);
		}
		user.changeNickname(nickname);
		try {
			userRepository.saveAndFlush(user);
		} catch (DataIntegrityViolationException e) {
			if (ConstraintViolations.violated(e).contains(CONSTRAINT_NICKNAME)) {
				throw new BusinessException(ErrorCode.USER_NICKNAME_TAKEN);
			}
			throw e;
		}
		return UserResponse.from(user);
	}

	@Transactional
	public void withdraw(long userId) {
		// users 행을 먼저 잠그고, 그 뒤 승인·신청과 같은 순서(사용자 → 신청 → 명부)를 지켜 동시 승인 결과를 덮어쓰지 않는다.
		// 운영진 수를 따지는 건 운영진 탈퇴뿐이라, 운영진이 아니면 본인 행만 잠근다(다른 운영진의 등급 변경·탈퇴를 막지 않는다).
		// 역할은 잠그기 전에 엔티티가 아닌 값으로만 읽는다.
		Role role = userRepository.findRoleById(userId)
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
		User user = role == Role.ADMIN ? lockAdminForWithdrawal(userId) : lockNonAdminForWithdrawal(userId);
		user.withdraw(clock.instant());
		authIdentityRepository.deleteByUserId(userId);
		refreshTokenRepository.deleteAllByUserId(userId);
		eventPublisher.publishEvent(new UserWithdrawnEvent(userId));
	}

	/**
	 * 운영진이 아니라고 읽은 사용자를 본인 행만 잠근다. 읽은 뒤 잠그기 전에 운영진으로 올라갔으면(잠근 행이 ADMIN) 운영진 전체
	 * 잠금으로 다시 판정한다. 이때는 본인 행을 쥔 채 더 작은 id의 운영진 행을 잠가 id 오름차순이 깨지므로, 같은 운영진 행을
	 * 기다리는 등급 변경·운영진 탈퇴와 교착할 수 있다. 승급 직후라는 좁은 틈에서만 생기고, DB가 교착을 감지해 한쪽을 롤백하므로
	 * 운영진 수가 틀리지는 않는다. 롤백된 쪽은 공통 처리기가 409 COMMON_CONFLICT_RETRY로 응답한다.
	 */
	private User lockNonAdminForWithdrawal(long userId) {
		User user = userRepository.findByIdForUpdate(userId)
				.filter(User::isActive)
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
		return user.getRole() == Role.ADMIN ? lockAdminForWithdrawal(userId) : user;
	}

	/** 등급 변경과 같은 잠금(활성 ADMIN 전부와 본인, id 오름차순)으로 운영진 수를 세고, 마지막 운영진이면 막는다. */
	private User lockAdminForWithdrawal(long userId) {
		List<User> locked = userRepository.findActiveAdminsAndUserForUpdate(userId);
		User user = locked.stream()
				.filter(u -> u.getId() == userId && u.isActive())
				.findFirst()
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
		ensureNotLastAdmin(user, locked.stream().filter(UserService::isActiveAdmin).count());
		return user;
	}

	/**
	 * 탈퇴 전에 잠금 없이 미리 확인한다. Apple 토큰 폐기 같은 외부 호출 전에 부르며, 최종 판정은 {@link #withdraw}의 잠금 안에서
	 * 한다.
	 */
	public void ensureNotLastAdmin(long userId) {
		userRepository.findById(userId)
				.filter(User::isActive)
				.ifPresent(user -> ensureNotLastAdmin(user,
						userRepository.countByRoleAndStatus(Role.ADMIN, UserStatus.ACTIVE)));
	}

	/** 활성 ADMIN이 본인 한 명뿐이면 탈퇴를 막는다. */
	private static void ensureNotLastAdmin(User user, long activeAdminCount) {
		if (user.getRole() == Role.ADMIN && activeAdminCount <= 1) {
			throw new BusinessException(ErrorCode.USER_WITHDRAW_LAST_ADMIN);
		}
	}

	private static boolean isActiveAdmin(User user) {
		return user.isActive() && user.getRole() == Role.ADMIN;
	}

	private User findActive(long userId) {
		return userRepository.findById(userId)
				.filter(User::isActive)
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
	}

}
