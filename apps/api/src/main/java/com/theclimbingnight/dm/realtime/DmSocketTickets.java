package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.dm.realtime.dto.DmSocketTicketResponse;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;

/**
 * WebSocket 핸드셰이크용 일회용 티켓을 메모리에 둔다(서버 한 대). 앱은 쿼리로만 값을 보낼 수 있어서
 * 접근 토큰 대신 30초짜리 티켓을 쓴다. 쓰면 바로 지운다.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketTickets {

	static final Duration TTL = Duration.ofSeconds(30);
	static final int MAX_PER_USER = 5;
	private static final int BYTES = 32;

	private record Entry(long userId, Instant expiresAt, long seq) {
	}

	private final Clock clock;
	private final SecureRandom random;
	private final Map<String, Entry> tickets = new HashMap<>();
	private long seq;

	public DmSocketTickets(Clock clock, SecureRandom random) {
		this.clock = clock;
		this.random = random;
	}

	/** 만료된 티켓을 지우고, 이 사용자의 살아 있는 티켓이 5개를 넘으면 가장 오래된 것을 지운다. */
	public synchronized DmSocketTicketResponse issue(long userId) {
		Instant now = clock.instant();
		tickets.values().removeIf(e -> now.isAfter(e.expiresAt()));
		String ticket = newTicket();
		Instant expiresAt = now.plus(TTL);
		tickets.put(ticket, new Entry(userId, expiresAt, seq++));
		List<Map.Entry<String, Entry>> mine = tickets.entrySet().stream()
				.filter(e -> e.getValue().userId() == userId)
				.sorted(Comparator.comparingLong(e -> e.getValue().seq()))
				.toList();
		for (int i = 0; i < mine.size() - MAX_PER_USER; i++) {
			tickets.remove(mine.get(i).getKey());
		}
		return new DmSocketTicketResponse(ticket, expiresAt.atOffset(ZoneOffset.UTC));
	}

	/** 지우면서 꺼낸다. 모르는 값이거나 만료됐으면 빈 값. */
	public synchronized OptionalLong consume(String ticket) {
		if (ticket == null) {
			return OptionalLong.empty();
		}
		Entry entry = tickets.remove(ticket);
		if (entry == null || clock.instant().isAfter(entry.expiresAt())) {
			return OptionalLong.empty();
		}
		return OptionalLong.of(entry.userId());
	}

	synchronized int size() {
		return tickets.size();
	}

	private String newTicket() {
		byte[] bytes = new byte[BYTES];
		random.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}
}
