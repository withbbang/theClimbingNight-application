package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.web.AuthenticatedUser;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.user.dto.UserResponse;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.OptionalLong;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 관리자 웹 세션을 만들고 확인하고 지운다. DB에는 토큰의 SHA-256만 둔다. */
@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@Transactional(readOnly = true)
public class WebSessionService {

	private static final int TOKEN_BYTES = 32;

	public record Created(String rawToken, UserResponse user) {
	}

	private final WebLoginCodes codes;
	private final WebLoginRateLimiter rateLimiter;
	private final WebSessionRepository sessions;
	private final UserRepository users;
	private final SecureRandom random;
	private final Clock clock;

	public WebSessionService(WebLoginCodes codes, WebLoginRateLimiter rateLimiter, WebSessionRepository sessions,
			UserRepository users, SecureRandom random, Clock clock) {
		this.codes = codes;
		this.rateLimiter = rateLimiter;
		this.sessions = sessions;
		this.users = users;
		this.random = random;
		this.clock = clock;
	}

	@Transactional
	public Created exchange(String code, String ip) {
		rateLimiter.acquire(ip);
		OptionalLong userId = codes.consume(code);
		if (userId.isEmpty()) {
			throw new BusinessException(ErrorCode.AUTH_WEB_CODE_INVALID);
		}
		// 사용자 행을 잠그고 확인한다. 강등(RoleChangeService.change)도 대상 행을 잠근 뒤 세션을 지우므로, 강등이 먼저면 여기서
		// 거절되고 교환이 먼저면 강등이 커밋 뒤의 이 세션까지 지운다. 이 트랜잭션은 users 한 행만 잠근다.
		User user = users.findByIdForUpdate(userId.getAsLong()).filter(WebSessionService::isActiveAdmin)
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_WEB_CODE_INVALID));
		byte[] bytes = new byte[TOKEN_BYTES];
		random.nextBytes(bytes);
		String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
		sessions.save(WebSession.create(user.getId(), hash(rawToken), clock.instant()));
		return new Created(rawToken, UserResponse.from(user));
	}

	@Transactional
	public Optional<AuthenticatedUser> authenticate(String rawToken) {
		Optional<WebSession> found = sessions.findByTokenHash(hash(rawToken));
		if (found.isEmpty()) {
			return Optional.empty();
		}
		WebSession session = found.get();
		Instant now = clock.instant();
		if (!session.isValidAt(now)) {
			sessions.deleteByIdIfExists(session.getId());
			return Optional.empty();
		}
		Optional<User> user = users.findById(session.getUserId()).filter(WebSessionService::isActiveAdmin);
		if (user.isEmpty()) {
			// 운영진이 아니면 세션을 지운다. 남겨 두면 만료 전에 다시 운영진이 됐을 때 되살아난다.
			sessions.deleteByIdIfExists(session.getId());
			return Optional.empty();
		}
		if (session.needsTouchAt(now)) {
			sessions.touch(session.getId(), now, now.minus(WebSession.TOUCH_INTERVAL));
		}
		return Optional.of(new AuthenticatedUser(session.getUserId(), Role.ADMIN));
	}

	@Transactional
	public void logout(String rawToken) {
		sessions.deleteByTokenHashIfExists(hash(rawToken));
	}

	@Transactional
	public void logoutAll(long userId) {
		sessions.deleteAllByUserId(userId);
	}

	public static String hash(String rawToken) {
		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(rawToken.getBytes(StandardCharsets.UTF_8));
			return HexFormat.of().formatHex(digest);
		} catch (NoSuchAlgorithmException e) {
			throw new IllegalStateException(e);
		}
	}

	private static boolean isActiveAdmin(User user) {
		return user.isActive() && user.getRole() == Role.ADMIN;
	}
}
