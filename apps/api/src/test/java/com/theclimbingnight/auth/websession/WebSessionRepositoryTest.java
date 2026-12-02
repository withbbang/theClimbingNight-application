package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.dao.DataIntegrityViolationException;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class WebSessionRepositoryTest {

	private static final Instant NOW = Instant.parse("2026-01-01T00:00:00Z");

	@Autowired
	WebSessionRepository webSessionRepository;

	@Autowired
	UserRepository userRepository;

	@Autowired
	EntityManager entityManager;

	private String hash(String c) {
		return c.repeat(64).substring(0, 64);
	}

	@Test
	void 토큰_해시는_유일하다() {
		// given
		User user = userRepository.save(User.create("a"));
		webSessionRepository.saveAndFlush(WebSession.create(user.getId(), hash("a"), NOW));

		// when & then
		assertThatThrownBy(
				() -> webSessionRepository.saveAndFlush(WebSession.create(user.getId(), hash("a"), NOW)))
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void 만료된_세션만_지운다() {
		// given
		User user = userRepository.save(User.create("a"));
		Instant idleBefore = NOW.minus(Duration.ofDays(7));
		Instant createdBefore = NOW.minus(Duration.ofDays(30));
		WebSession idle = webSessionRepository
				.save(WebSession.create(user.getId(), hash("1"), idleBefore.minusSeconds(1)));
		WebSession old = webSessionRepository
				.save(WebSession.create(user.getId(), hash("2"), createdBefore.minusSeconds(1)));
		org.springframework.test.util.ReflectionTestUtils.setField(old, "lastUsedAt", NOW);
		WebSession fresh = webSessionRepository.saveAndFlush(WebSession.create(user.getId(), hash("3"), NOW));
		entityManager.flush();
		entityManager.clear();

		// when
		int deleted = webSessionRepository.deleteExpired(idleBefore, createdBefore);

		// then
		assertThat(deleted).isEqualTo(2);
		assertThat(webSessionRepository.findAll()).extracting(WebSession::getId).containsExactly(fresh.getId());
		assertThat(idle.getId()).isNotNull();
	}

	@Test
	void 사용자의_세션을_모두_지운다() {
		// given
		User a = userRepository.save(User.create("a"));
		User b = userRepository.save(User.create("b"));
		webSessionRepository.save(WebSession.create(a.getId(), hash("1"), NOW));
		webSessionRepository.save(WebSession.create(a.getId(), hash("2"), NOW));
		WebSession other = webSessionRepository.save(WebSession.create(b.getId(), hash("3"), NOW));

		// when
		webSessionRepository.deleteAllByUserId(a.getId());
		entityManager.clear();

		// then
		assertThat(webSessionRepository.findAll()).extracting(WebSession::getId).containsExactly(other.getId());
	}

	@Test
	void id나_토큰_해시로_지울_때_행이_없어도_예외가_없다() {
		// given
		User user = userRepository.save(User.create("a"));
		WebSession byId = webSessionRepository.save(WebSession.create(user.getId(), hash("1"), NOW));
		WebSession byHash = webSessionRepository.save(WebSession.create(user.getId(), hash("2"), NOW));
		WebSession kept = webSessionRepository.save(WebSession.create(user.getId(), hash("3"), NOW));

		// when
		int deletedById = webSessionRepository.deleteByIdIfExists(byId.getId());
		int deletedByHash = webSessionRepository.deleteByTokenHashIfExists(hash("2"));
		int missingId = webSessionRepository.deleteByIdIfExists(byId.getId());
		int missingHash = webSessionRepository.deleteByTokenHashIfExists(hash("2"));
		entityManager.clear();

		// then
		assertThat(deletedById).isEqualTo(1);
		assertThat(deletedByHash).isEqualTo(1);
		assertThat(missingId).isZero();
		assertThat(missingHash).isZero();
		assertThat(webSessionRepository.findAll()).extracting(WebSession::getId).containsExactly(kept.getId());
		assertThat(byHash.getId()).isNotNull();
	}

	@Test
	void 마지막_사용이_기준보다_이전일_때만_갱신한다() {
		// given: 기준(NOW - 1분) 바로 이전과 정확히 기준인 세션
		User user = userRepository.save(User.create("a"));
		Instant threshold = NOW.minus(WebSession.TOUCH_INTERVAL);
		WebSession stale = webSessionRepository
				.save(WebSession.create(user.getId(), hash("1"), threshold.minusSeconds(1)));
		WebSession recent = webSessionRepository.save(WebSession.create(user.getId(), hash("2"), threshold));
		entityManager.flush();
		entityManager.clear();

		// when
		int staleUpdated = webSessionRepository.touch(stale.getId(), NOW, threshold);
		int recentUpdated = webSessionRepository.touch(recent.getId(), NOW, threshold);
		int missingUpdated = webSessionRepository.touch(-1L, NOW, threshold);
		entityManager.clear();

		// then
		assertThat(staleUpdated).isEqualTo(1);
		assertThat(recentUpdated).isZero();
		assertThat(missingUpdated).isZero();
		assertThat(webSessionRepository.findById(stale.getId()).orElseThrow().getLastUsedAt()).isEqualTo(NOW);
		assertThat(webSessionRepository.findById(recent.getId()).orElseThrow().getLastUsedAt())
				.isEqualTo(threshold);
	}
}
