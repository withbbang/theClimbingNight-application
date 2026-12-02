package com.theclimbingnight.auth.websession;

import java.time.Clock;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 만료된 관리자 웹 세션을 하루 한 번 지운다. 스케줄은 SchedulingConfig가 켜져 있을 때만 돈다. */
@Component
public class WebSessionCleanupJob {

	private static final Logger log = LoggerFactory.getLogger(WebSessionCleanupJob.class);

	private final WebSessionRepository sessions;
	private final Clock clock;

	public WebSessionCleanupJob(WebSessionRepository sessions, Clock clock) {
		this.sessions = sessions;
		this.clock = clock;
	}

	@Scheduled(cron = "0 30 4 * * *", zone = "Asia/Seoul")
	@Transactional
	public void run() {
		Instant now = clock.instant();
		int removed = sessions.deleteExpired(now.minus(WebSession.IDLE), now.minus(WebSession.MAX));
		if (removed > 0) {
			log.info("만료된 관리자 웹 세션 {}개 삭제", removed);
		}
	}
}
