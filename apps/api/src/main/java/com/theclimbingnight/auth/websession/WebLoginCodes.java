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
import java.util.Optional;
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
		return new WebLoginCodeResponse(code, expiresAt.atOffset(ZoneOffset.UTC), TTL.toSeconds());
	}

	/** 꺼낸 코드. 교환이 롤백되면 {@link #restore}로 되살린다. */
	public record Consumed(String code, long userId, Instant expiresAt) {
	}

	/** `-`·공백을 빼고 대문자로 바꿔 찾는다. 있으면 지우면서 돌려주고, 없거나 만료됐으면 빈 값. */
	public synchronized Optional<Consumed> consume(String rawInput) {
		if (rawInput == null) {
			return Optional.empty();
		}
		String code = rawInput.replaceAll("[-\\s]", "").toUpperCase(Locale.ROOT);
		Entry entry = codes.remove(code);
		if (entry == null || !clock.instant().isBefore(entry.expiresAt())) {
			return Optional.empty();
		}
		return Optional.of(new Consumed(code, entry.userId(), entry.expiresAt()));
	}

	/**
	 * 꺼낸 코드를 원래 만료 시각 그대로 되살린다. 이미 만료됐거나, 그사이 이 사용자가 새 코드를 받았거나(사용자당 하나), 같은 코드가
	 * 다시 쓰이고 있으면 되살리지 않는다.
	 */
	public synchronized void restore(Consumed consumed) {
		if (!clock.instant().isBefore(consumed.expiresAt()) || codes.containsKey(consumed.code())
				|| codes.values().stream().anyMatch(e -> e.userId() == consumed.userId())) {
			return;
		}
		codes.put(consumed.code(), new Entry(consumed.userId(), consumed.expiresAt()));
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
