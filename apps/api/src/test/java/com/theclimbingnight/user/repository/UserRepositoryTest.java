package com.theclimbingnight.user.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.dao.DataIntegrityViolationException;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class UserRepositoryTest {

	@Autowired
	UserRepository userRepository;

	@Test
	void 닉네임은_중복될_수_없다() {
		// given
		userRepository.saveAndFlush(User.create("climber"));

		// when & then
		assertThatThrownBy(() -> userRepository.saveAndFlush(User.create("climber")))
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void 탈퇴한_사용자는_여럿이어도_닉네임_충돌이_없다() {
		// given
		User a = userRepository.save(User.create("a"));
		User b = userRepository.save(User.create("b"));

		// when
		a.withdraw(Instant.parse("2026-01-01T00:00:00Z"));
		b.withdraw(Instant.parse("2026-01-01T00:00:00Z"));

		// then
		assertThatCode(() -> userRepository.flush()).doesNotThrowAnyException();
		assertThat(a.getNickname()).isNull();
	}

	@Test
	void 닉네임_존재_확인은_대소문자를_무시한다() {
		// given
		userRepository.saveAndFlush(User.create("Climber"));

		// when
		boolean exists = userRepository.existsByNicknameIgnoreCase("climber");

		// then
		assertThat(exists).isTrue();
	}

	private User saved(String nickname, Role role) {
		User user = User.create(nickname);
		user.changeRole(role);
		return userRepository.save(user);
	}

	@Test
	void 운영진_id는_활성_운영진만_id_순으로_읽는다() {
		// given
		User admin2 = saved("admin2", Role.ADMIN);
		saved("member", Role.MEMBER);
		User admin1 = saved("admin1", Role.ADMIN);
		User gone = saved("gone", Role.ADMIN);
		gone.withdraw(Instant.parse("2026-01-01T00:00:00Z"));
		userRepository.flush();

		// when
		List<Long> ids = userRepository.findActiveAdminIds();

		// then
		assertThat(ids).containsExactly(admin2.getId(), admin1.getId());
	}

	@Test
	void id_목록으로_잠그면_id_오름차순으로_돌려준다() {
		// given
		User a = saved("a", Role.MEMBER);
		User b = saved("b", Role.ADMIN);
		User c = saved("c", Role.USER);
		userRepository.flush();

		// when
		List<User> locked = userRepository.findAllByIdForUpdate(List.of(c.getId(), a.getId(), b.getId()));

		// then
		assertThat(locked).extracting(User::getId).containsExactly(a.getId(), b.getId(), c.getId());
	}

	@Test
	void 운영진_잠금은_활성_운영진과_대상만_id_순으로_돌려준다() {
		// given: 대상 member는 운영진 사이 id, 관계없는 회원·탈퇴한 운영진은 빠져야 한다
		User admin1 = saved("admin1", Role.ADMIN);
		User target = saved("target", Role.MEMBER);
		saved("other", Role.MEMBER);
		User admin2 = saved("admin2", Role.ADMIN);
		User gone = saved("gone", Role.ADMIN);
		gone.withdraw(Instant.parse("2026-01-01T00:00:00Z"));
		userRepository.flush();

		// when
		List<User> locked = userRepository.findActiveAdminsAndUserForUpdate(target.getId());

		// then
		assertThat(locked).extracting(User::getId).containsExactly(admin1.getId(), target.getId(), admin2.getId());
	}
}
