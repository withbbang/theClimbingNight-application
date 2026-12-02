package com.theclimbingnight.auth.websession;

import com.theclimbingnight.auth.websession.dto.WebLoginCodeResponse;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalLong;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;

/**
 * 관리자 웹 로그인용 일회용 코드를 메모리에 둔다(서버 한 대). 수명 60초, 쓰면 지우고, 사용자당 하나만 살아 있다.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class WebLoginCodes {

	static final Duration TTL = Duration.ofSeconds(60);
	static final int LENGTH = 8;
	static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

	private record Entry(long userId, Instant expiresAt) {
	}

	private final Clock clock;
	private final SecureRandom random;
	private final Map<String, Entry> codes = new HashMap<>();

	public WebLoginCodes(Clock clock, SecureRandom random) {
		this.clock = clock;
		this.random = random;
	}

	/** 만료된 코드와 이 사용자의 이전 코드를 지우고 새 코드를 낸다. */
	public synchronized WebLoginCodeResponse issue(long userId) {
		Instant now = clock.instant();
		codes.values().removeIf(e -> !now.isBefore(e.expiresAt()) || e.userId() == userId);
		String code;
		do {
			code = newCode();
		} while (codes.containsKey(code));
		Instant expiresAt = now.plus(TTL);
		codes.put(code, new Entry(userId, expiresAt));
		return new WebLoginCodeResponse(code, expiresAt.atOffset(ZoneOffset.UTC));
	}

	/** `-`·공백을 빼고 대문자로 바꿔 찾는다. 있으면 지우면서 사용자 ID를 돌려주고, 없거나 만료됐으면 빈 값. */
	public synchronized OptionalLong consume(String rawInput) {
		if (rawInput == null) {
			return OptionalLong.empty();
		}
		String code = rawInput.replaceAll("[-\\s]", "").toUpperCase(Locale.ROOT);
		Entry entry = codes.remove(code);
		if (entry == null || !clock.instant().isBefore(entry.expiresAt())) {
			return OptionalLong.empty();
		}
		return OptionalLong.of(entry.userId());
	}

	synchronized int size() {
		return codes.size();
	}

	private String newCode() {
		StringBuilder sb = new StringBuilder(LENGTH);
		for (int i = 0; i < LENGTH; i++) {
			sb.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
		}
		return sb.toString();
	}
}
