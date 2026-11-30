package com.theclimbingnight.dm.realtime;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/**
 * 커밋 뒤 DM 이벤트 보내기 전용 실행기. 스레드 1개라 이벤트는 커밋된 순서대로 나간다. 큐 2000개, 종료 때 5초까지 기다린다.
 * 이미 pushExecutor가 Executor 빈이라 Boot의 applicationTaskExecutor는 원래 만들어지지 않는다(이 빈이 바꾸는 것 없음).
 */
@Configuration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmEventConfig {

	@Bean
	TaskExecutor dmEventExecutor() {
		ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
		executor.setCorePoolSize(1);
		executor.setMaxPoolSize(1);
		executor.setQueueCapacity(2000);
		executor.setThreadNamePrefix("dm-event-");
		executor.setWaitForTasksToCompleteOnShutdown(true);
		executor.setAwaitTerminationSeconds(5);
		return executor;
	}
}
