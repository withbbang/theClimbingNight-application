package com.theclimbingnight.dm.push;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/** DM 새 메시지 푸시 전용 실행기. 다른 푸시({@code pushExecutor})와 큐를 나눠, DM이 몰려도 공지·벙 알림이 밀리지 않게 한다. */
@Configuration
public class DmPushConfig {

	@Bean
	TaskExecutor dmPushExecutor() {
		ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
		executor.setCorePoolSize(1);
		executor.setMaxPoolSize(1);
		executor.setQueueCapacity(1000);
		executor.setThreadNamePrefix("dm-push-");
		executor.setWaitForTasksToCompleteOnShutdown(true);
		executor.setAwaitTerminationSeconds(10);
		return executor;
	}
}
