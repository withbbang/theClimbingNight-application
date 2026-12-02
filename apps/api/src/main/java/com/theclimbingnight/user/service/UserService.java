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
		// users 행을 먼저 잠근다. 등급 변경과 같은 잠금(활성 ADMIN 전부와 본인, id 오름차순)이라 동시 강등과 겹쳐도
		// 운영진 수를 정확히 세고, 그 뒤 승인·신청과 같은 순서(사용자 → 신청 → 명부)를 지켜 동시 승인 결과를 덮어쓰지 않는다.
		List<User> locked = userRepository.findActiveAdminsAndUserForUpdate(userId);
		User user = locked.stream()
				.filter(u -> u.getId() == userId && u.isActive())
				.findFirst()
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
		ensureNotLastAdmin(user, locked.stream().filter(UserService::isActiveAdmin).count());
		user.withdraw(clock.instant());
		authIdentityRepository.deleteByUserId(userId);
		refreshTokenRepository.deleteAllByUserId(userId);
		eventPublisher.publishEvent(new UserWithdrawnEvent(userId));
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
