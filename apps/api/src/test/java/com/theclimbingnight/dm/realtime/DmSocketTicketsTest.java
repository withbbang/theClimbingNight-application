package com.theclimbingnight.dm.realtime;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.dm.realtime.dto.DmSocketTicketResponse;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class DmSocketTicketsTest {

	private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");

	private final MutableClock clock = new MutableClock(NOW);
	private final DmSocketTickets tickets = new DmSocketTickets(clock, new SecureRandom());

	@Test
	void 티켓은_30초_뒤에_만료되는_43자_base64url_값이다() {
		// when
		DmSocketTicketResponse issued = tickets.issue(1L);

		// then
		assertThat(issued.ticket()).matches("[A-Za-z0-9_-]{43}");
		assertThat(issued.expiresAt()).isEqualTo(OffsetDateTime.ofInstant(NOW.plusSeconds(30), ZoneOffset.UTC));
	}

	@Test
	void 티켓은_한_번만_쓸_수_있다() {
		// given
		String ticket = tickets.issue(7L).ticket();

		// when / then
		assertThat(tickets.consume(ticket)).hasValue(7L);
		assertThat(tickets.consume(ticket)).isEmpty();
	}

	@Test
	void 만료_시각까지는_쓸_수_있고_지나면_빈_값이다() {
		// given
		String fresh = tickets.issue(1L).ticket();
		String stale = tickets.issue(1L).ticket();

		// when
		clock.advance(Duration.ofSeconds(30));
		boolean atExpiry = tickets.consume(fresh).isPresent();
		clock.advance(Duration.ofMillis(1));

		// then
		assertThat(atExpiry).isTrue();
		assertThat(tickets.consume(stale)).isEmpty();
	}

	@Test
	void 모르는_티켓이나_null은_빈_값이다() {
		// when / then
		assertThat(tickets.consume("nope")).isEmpty();
		assertThat(tickets.consume(null)).isEmpty();
	}

	@Test
	void 여섯_번째_발급이면_가장_오래된_티켓이_무효가_된다() {
		// given
		String first = tickets.issue(3L).ticket();
		clock.advance(Duration.ofMillis(1));
		String second = tickets.issue(3L).ticket();
		for (int i = 0; i < 4; i++) {
			clock.advance(Duration.ofMillis(1));
			tickets.issue(3L);
		}

		// when / then
		assertThat(tickets.consume(first)).isEmpty();
		assertThat(tickets.consume(second)).hasValue(3L);
	}

	@Test
	void 다른_사용자의_티켓_수는_서로_영향이_없다() {
		// given
		String other = tickets.issue(9L).ticket();
		for (int i = 0; i < 6; i++) {
			tickets.issue(3L);
		}

		// when / then
		assertThat(tickets.consume(other)).hasValue(9L);
	}

	@Test
	void 발급할_때_만료된_티켓을_지운다() {
		// given
		tickets.issue(1L);
		tickets.issue(2L);
		clock.advance(Duration.ofSeconds(31));

		// when
		tickets.issue(3L);

		// then
		assertThat(tickets.size()).isEqualTo(1);
	}
}
