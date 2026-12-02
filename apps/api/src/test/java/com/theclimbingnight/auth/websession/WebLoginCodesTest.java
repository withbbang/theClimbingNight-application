package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.auth.websession.dto.WebLoginCodeResponse;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class WebLoginCodesTest {

	private static final Instant NOW = Instant.parse("2026-12-02T00:00:00Z");

	/** nextInt(bound)가 0, 1, 2, ... 순서로 나오는 결정적 난수. */
	private static class SequenceRandom extends SecureRandom {
		private int next;

		@Override
		public int nextInt(int bound) {
			return (next++) % bound;
		}
	}

	private final MutableClock clock = new MutableClock(NOW);
	private final WebLoginCodes codes = new WebLoginCodes(clock, new SecureRandom());

	@Test
	void 코드는_정해진_글자_8자다() {
		// given
		WebLoginCodes deterministic = new WebLoginCodes(clock, new SequenceRandom());

		// when
		WebLoginCodeResponse issued = deterministic.issue(1L);
		WebLoginCodeResponse random = codes.issue(2L);

		// then
		assertThat(issued.code()).isEqualTo("23456789");
		assertThat(issued.expiresAt()).isEqualTo(OffsetDateTime.ofInstant(NOW.plusSeconds(60), ZoneOffset.UTC));
		assertThat(random.code()).matches("[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}");
	}

	@Test
	void 하이픈과_공백과_소문자를_무시하고_찾는다() {
		// given
		WebLoginCodes deterministic = new WebLoginCodes(clock, new SequenceRandom());
		String code = deterministic.issue(7L).code();
		String typed = (code.substring(0, 4) + "-" + code.substring(4)).toLowerCase() + " ";

		// when, then
		assertThat(deterministic.consume(" " + typed)).map(WebLoginCodes.Consumed::userId).hasValue(7L);
	}

	@Test
	void 한_번_쓰면_다시_쓸_수_없다() {
		// given
		String code = codes.issue(7L).code();

		// when, then
		assertThat(codes.consume(code)).map(WebLoginCodes.Consumed::userId).hasValue(7L);
		assertThat(codes.consume(code)).isEmpty();
	}

	@Test
	void 모르는_값과_null은_빈_값이다() {
		assertThat(codes.consume("ZZZZZZZZ")).isEmpty();
		assertThat(codes.consume(null)).isEmpty();
	}

	@Test
	void 육십초가_지나면_못_쓴다() {
		// given
		String early = codes.issue(1L).code();
		String late = codes.issue(2L).code();

		// when
		clock.advance(Duration.ofSeconds(59));
		boolean at59 = codes.consume(early).isPresent();
		clock.advance(Duration.ofSeconds(1));

		// then
		assertThat(at59).isTrue();
		assertThat(codes.consume(late)).isEmpty();
	}

	@Test
	void 새로_받으면_이전_코드는_못_쓴다() {
		// given
		String first = codes.issue(7L).code();
		String second = codes.issue(7L).code();

		// when, then
		assertThat(codes.consume(first)).isEmpty();
		assertThat(codes.consume(second)).map(WebLoginCodes.Consumed::userId).hasValue(7L);
	}

	@Test
	void 발급할_때_만료된_항목을_지운다() {
		// given
		codes.issue(1L);
		clock.advance(Duration.ofSeconds(61));

		// when
		codes.issue(2L);

		// then
		assertThat(codes.size()).isEqualTo(1);
	}

	@Test
	void 꺼낸_코드를_되살리면_남은_시간_안에_다시_쓸_수_있다() {
		// given
		String code = codes.issue(7L).code();
		clock.advance(Duration.ofSeconds(30));
		WebLoginCodes.Consumed consumed = codes.consume(code).orElseThrow();

		// when
		codes.restore(consumed);

		// then: 만료 시각은 처음 그대로다
		clock.advance(Duration.ofSeconds(29));
		assertThat(codes.consume(code)).contains(consumed);
		codes.restore(consumed);
		clock.advance(Duration.ofSeconds(1));
		assertThat(codes.consume(code)).isEmpty();
	}

	@Test
	void 만료된_코드는_되살리지_않는다() {
		// given
		String code = codes.issue(7L).code();
		WebLoginCodes.Consumed consumed = codes.consume(code).orElseThrow();
		clock.advance(Duration.ofSeconds(60));

		// when
		codes.restore(consumed);

		// then
		assertThat(codes.size()).isZero();
	}

	@Test
	void 그사이_새_코드를_받았으면_이전_코드를_되살리지_않는다() {
		// given
		String first = codes.issue(7L).code();
		WebLoginCodes.Consumed consumed = codes.consume(first).orElseThrow();
		String second = codes.issue(7L).code();

		// when
		codes.restore(consumed);

		// then
		assertThat(codes.consume(first)).isEmpty();
		assertThat(codes.consume(second)).map(WebLoginCodes.Consumed::userId).hasValue(7L);
	}
}
