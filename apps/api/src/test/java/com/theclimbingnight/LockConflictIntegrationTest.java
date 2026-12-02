package com.theclimbingnight;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.theclimbingnight.auth.service.JwtTokenService;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/** 다른 트랜잭션이 행 잠금을 쥔 채 잠금 대기 시간이 지나면 탈퇴 요청이 409로 끝나는지 실제 H2로 확인한다. */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:lock-conflict;MODE=MySQL;LOCK_TIMEOUT=500")
@AutoConfigureMockMvc
class LockConflictIntegrationTest {

	@Autowired MockMvc mockMvc;
	@Autowired UserRepository userRepository;
	@Autowired JwtTokenService jwtTokenService;
	@Autowired TransactionTemplate transactionTemplate;

	private User user;

	@AfterEach
	void tearDown() {
		if (user != null) {
			userRepository.deleteById(user.getId());
		}
	}

	@Test
	void 다른_트랜잭션이_행을_쥐고_있어_잠금_대기가_넘으면_탈퇴는_409다() throws Exception {
		// given
		user = userRepository.saveAndFlush(User.create("잠금충돌"));
		String bearer = "Bearer " + jwtTokenService.issueAccessToken(user.getId()).token();

		// when
		ResultActions result = transactionTemplate.execute(status -> {
			userRepository.findByIdForUpdate(user.getId()).orElseThrow();
			return CompletableFuture.supplyAsync(() -> {
				try {
					return mockMvc.perform(delete("/api/v1/users/me").header("Authorization", bearer));
				} catch (Exception e) {
					throw new IllegalStateException(e);
				}
			}).orTimeout(20, TimeUnit.SECONDS).join();
		});

		// then
		result.andExpect(status().isConflict())
				.andExpect(jsonPath("$.error.code").value("COMMON_CONFLICT_RETRY"));
	}

}
