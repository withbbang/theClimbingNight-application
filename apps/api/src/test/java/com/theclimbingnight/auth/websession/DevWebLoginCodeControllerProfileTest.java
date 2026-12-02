package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;

/** 기본 프로필이 local이라, local이 아닌 프로필로 띄워 개발용 빈이 빠지는지 본다. */
@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:dev-web-login-profile;MODE=MySQL;DB_CLOSE_DELAY=-1",
		"spring.datasource.username=sa", "spring.jpa.hibernate.ddl-auto=validate", "app.scheduling.enabled=false",
		"app.auth.jwt-secret=profile-test-secret-0123456789-0123456789"})
@ActiveProfiles("profile-test")
class DevWebLoginCodeControllerProfileTest {

	@Autowired
	ApplicationContext context;

	@Test
	void local이_아니면_개발용_코드_API가_없다() {
		assertThat(context.getBeanNamesForType(DevWebLoginCodeController.class)).isEmpty();
	}
}
