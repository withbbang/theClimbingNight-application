package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import java.time.Clock;

/** 서블릿이 없는 워커 컨텍스트에는 웹 전용 빈이 뜨지 않는다. */
class WebOnlyBeansContextTest {

	@EnableConfigurationProperties(AdminWebProperties.class)
	static class Config {
	}

	private static final Class<?>[] WEB_ONLY = {WebSessionCookies.class, AdminWebCsrfGuard.class,
			WebLoginRateLimiter.class};

	@Test
	void 서블릿이_없으면_세_빈이_없다() {
		new ApplicationContextRunner().withBean(Clock.class, Clock::systemUTC)
				.withUserConfiguration(Config.class).withUserConfiguration(WEB_ONLY)
				.run(ctx -> {
					assertThat(ctx).doesNotHaveBean(WebSessionCookies.class);
					assertThat(ctx).doesNotHaveBean(AdminWebCsrfGuard.class);
					assertThat(ctx).doesNotHaveBean(WebLoginRateLimiter.class);
				});
	}

	@Test
	void 서블릿_앱에는_세_빈이_있다() {
		new WebApplicationContextRunner().withBean(Clock.class, Clock::systemUTC)
				.withUserConfiguration(Config.class).withUserConfiguration(WEB_ONLY)
				.run(ctx -> {
					assertThat(ctx).hasSingleBean(WebSessionCookies.class);
					assertThat(ctx).hasSingleBean(AdminWebCsrfGuard.class);
					assertThat(ctx).hasSingleBean(WebLoginRateLimiter.class);
				});
	}
}
