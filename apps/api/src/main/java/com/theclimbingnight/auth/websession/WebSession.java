package com.theclimbingnight.auth.websession;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 관리자 웹 로그인 세션. 만료 시각은 두지 않고 마지막 사용·생성 시각으로 계산한다. */
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "web_sessions")
public class WebSession {

	public static final Duration IDLE = Duration.ofDays(7);
	public static final Duration MAX = Duration.ofDays(30);
	public static final Duration TOUCH_INTERVAL = Duration.ofMinutes(1);

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(name = "user_id", nullable = false)
	private long userId;

	@Column(name = "token_hash", nullable = false, unique = true, length = 64, columnDefinition = "CHAR(64)")
	private String tokenHash;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "last_used_at", nullable = false)
	private Instant lastUsedAt;

	public static WebSession create(long userId, String tokenHash, Instant now) {
		WebSession session = new WebSession();
		session.userId = userId;
		session.tokenHash = tokenHash;
		session.createdAt = now;
		session.lastUsedAt = now;
		return session;
	}

	/** 마지막 사용 후 7일, 만든 후 30일 중 먼저 오는 시각 이후면 무효. */
	public boolean isValidAt(Instant now) {
		return now.isBefore(lastUsedAt.plus(IDLE)) && now.isBefore(createdAt.plus(MAX));
	}

	/**
	 * 마지막 갱신에서 1분을 넘게 지났으면 갱신 대상이다. 갱신은 엔티티를 바꾸지 않고 {@link WebSessionRepository#touch}로 한다
	 * (같은 조건을 DB에서 다시 본다).
	 */
	public boolean needsTouchAt(Instant now) {
		return Duration.between(lastUsedAt, now).compareTo(TOUCH_INTERVAL) > 0;
	}
}
