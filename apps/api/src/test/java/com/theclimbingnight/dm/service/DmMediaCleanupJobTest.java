package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.common.config.JpaAuditingConfig;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

@DataJpaTest
@Import({JpaAuditingConfig.class, DmMediaCleanupJob.class, DmMediaCleanupJobTest.TestClock.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmMediaCleanupJobTest {

	private static final Instant NOW = Instant.parse("2026-12-01T12:00:00Z");

	@TestConfiguration
	static class TestClock {
		@Bean
		Clock clock() {
			return new MutableClock(NOW);
		}
	}

	@Autowired DmMediaCleanupJob job;
	@Autowired DmMediaRepository medias;
	@Autowired DmRoomRepository rooms;
	@Autowired UserRepository users;
	@Autowired JdbcTemplate jdbc;
	@Autowired EntityManager em;

	private DmMedia mediaCreatedAt(long roomId, long uploader, Instant createdAt) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = medias.saveAndFlush(DmMedia.start(roomId, uploader, UUID.randomUUID().toString(),
				"uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 10L));
		jdbc.update("update dm_media set created_at = ? where id = ?",
				LocalDateTime.ofInstant(createdAt, ZoneOffset.UTC), media.getId());
		return media;
	}

	@Test
	void 만든_지_24시간_넘은_UPLOADING만_지운다() {
		// given
		long a = users.saveAndFlush(User.create("정리가")).getId();
		long b = users.saveAndFlush(User.create("정리나")).getId();
		long room = rooms.saveAndFlush(DmRoom.direct(a, b, a)).getId();
		DmMedia old = mediaCreatedAt(room, a, NOW.minus(Duration.ofHours(25)));
		DmMedia fresh = mediaCreatedAt(room, a, NOW.minus(Duration.ofHours(23)));
		DmMedia processing = mediaCreatedAt(room, a, NOW.minus(Duration.ofHours(48)));
		jdbc.update("update dm_media set status = 'PROCESSING' where id = ?", processing.getId());
		em.clear();

		// when
		job.run();

		// then
		medias.flush();
		assertThat(medias.findAllById(List.of(old.getId(), fresh.getId(), processing.getId())))
				.extracting(DmMedia::getId).containsExactlyInAnyOrder(fresh.getId(), processing.getId());
		assertThat(medias.findById(processing.getId()).orElseThrow().getStatus())
				.isEqualTo(DmMediaStatus.PROCESSING);
	}
}
