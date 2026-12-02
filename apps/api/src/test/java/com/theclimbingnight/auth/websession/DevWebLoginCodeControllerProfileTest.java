package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.theclimbingnight.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.ApplicationContext;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.context.ActiveProfiles;

/**
 * 개발용 코드 API는 local 프로필과 {@code app.admin-web.dev-login-enabled=true}가 둘 다 있어야 뜬다. 기본 프로필이 local이라
 * 운영에서 프로필을 빠뜨려도 설정 없이는 열리지 않아야 한다.
 */
@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:dev-web-login-profile;MODE=MySQL;DB_CLOSE_DELAY=-1",
		"spring.datasource.username=sa", "spring.jpa.hibernate.ddl-auto=validate", "app.scheduling.enabled=false",
		"app.auth.jwt-secret=profile-test-secret-0123456789-0123456789"})
@ActiveProfiles("profile-test")
class DevWebLoginCodeControllerProfileTest {

	@Autowired
	ApplicationContext context;

	private final WebApplicationContextRunner runner = new WebApplicationContextRunner()
			.withBean(WebLoginCodes.class, () -> mock(WebLoginCodes.class))
			.withBean(UserRepository.class, () -> mock(UserRepository.class))
			.withUserConfiguration(DevWebLoginCodeController.class);

	private WebApplicationContextRunner withProfile(String profile) {
		return runner.withInitializer(ctx -> ctx.getEnvironment().setActiveProfiles(profile));
	}

	@Test
	void local이_아니면_개발용_코드_API가_없다() {
		assertThat(context.getBeanNamesForType(DevWebLoginCodeController.class)).isEmpty();
	}

	@Test
	void local이어도_설정이_없으면_개발용_코드_API가_없다() {
		withProfile("local")
				.run(ctx -> assertThat(ctx).doesNotHaveBean(DevWebLoginCodeController.class));
	}

	@Test
	void local이어도_설정이_false면_개발용_코드_API가_없다() {
		withProfile("local").withPropertyValues("app.admin-web.dev-login-enabled=false")
				.run(ctx -> assertThat(ctx).doesNotHaveBean(DevWebLoginCodeController.class));
	}

	@Test
	void 설정이_true여도_local이_아니면_개발용_코드_API가_없다() {
		withProfile("prod").withPropertyValues("app.admin-web.dev-login-enabled=true")
				.run(ctx -> assertThat(ctx).doesNotHaveBean(DevWebLoginCodeController.class));
	}

	@Test
	void local이고_설정이_true면_개발용_코드_API가_뜬다() {
		withProfile("local").withPropertyValues("app.admin-web.dev-login-enabled=true")
				.run(ctx -> assertThat(ctx).hasSingleBean(DevWebLoginCodeController.class));
	}

	@Test
	void 기본_설정은_개발용_코드_API를_끈다() {
		assertThat(context.getEnvironment().getProperty("app.admin-web.dev-login-enabled")).isEqualTo("false");
	}

	@Test
	void 로컬_설정_파일만_개발용_코드_API를_켠다() {
		// given
		YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
		yaml.setResources(new ClassPathResource("application-local.yml"));

		// when, then
		assertThat(yaml.getObject()).containsEntry("app.admin-web.dev-login-enabled", true);
	}
}
