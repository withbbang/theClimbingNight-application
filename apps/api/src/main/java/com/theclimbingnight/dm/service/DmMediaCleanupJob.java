package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 완료하지 않고 24시간이 지난 DM 사진 UPLOADING 행을 지운다(작업이 없다). 업로드 객체는 버킷 수명 주기가 지운다.
 * 지우기 직전에 행을 잠그고 다시 UPLOADING인지 봐서, 막 완료된 사진을 지우지 않는다.
 */
@Component
public class DmMediaCleanupJob {

	private static final Logger log = LoggerFactory.getLogger(DmMediaCleanupJob.class);
	static final Duration MAX_AGE = Duration.ofHours(24);

	private final DmMediaRepository medias;
	private final Clock clock;

	public DmMediaCleanupJob(DmMediaRepository medias, Clock clock) {
		this.medias = medias;
		this.clock = clock;
	}

	@Scheduled(cron = "0 25 * * * *", zone = "Asia/Seoul")
	@Transactional
	public void run() {
		Instant cutoff = clock.instant().minus(MAX_AGE);
		List<Long> ids = medias.findIdsByStatusCreatedBefore(DmMediaStatus.UPLOADING, cutoff);
		int removed = 0;
		for (Long id : ids) {
			DmMedia media = medias.findByIdForUpdate(id).orElse(null);
			if (media == null || media.getStatus() != DmMediaStatus.UPLOADING) {
				continue;
			}
			medias.delete(media);
			removed++;
		}
		if (removed > 0) {
			log.info("오래된 DM 사진 업로드 {}개 삭제", removed);
		}
	}
}
