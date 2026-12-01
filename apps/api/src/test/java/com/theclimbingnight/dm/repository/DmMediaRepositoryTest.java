package com.theclimbingnight.dm.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;

@DataJpaTest
@org.springframework.context.annotation.Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmMediaRepositoryTest {

	@Autowired DmMediaRepository medias;
	@Autowired DmRoomRepository rooms;
	@Autowired UserRepository users;
	@Autowired EntityManager em;
	@Autowired Clock clock;

	private long user(String nickname) {
		return users.saveAndFlush(User.create(nickname)).getId();
	}

	private long room(long a, long b) {
		return rooms.saveAndFlush(DmRoom.direct(a, b, a)).getId();
	}

	private DmMedia save(long room, long uploader, String clientMessageId) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		return medias.saveAndFlush(DmMedia.start(room, uploader, clientMessageId, "uploads/" + hex + ".jpg",
				"dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 100L));
	}

	private DmMedia save(long room, long uploader) {
		return save(room, uploader, UUID.randomUUID().toString());
	}

	@Test
	void client_message_id_unique_per_uploader() {
		long a = user("가");
		long b = user("나");
		long room = room(a, b);
		String cid = "11111111-1111-1111-1111-111111111111";
		save(room, a, cid);

		save(room, b, cid);
		assertThat(medias.findByUploaderIdAndClientMessageId(b, cid)).isPresent();
		assertThatThrownBy(() -> save(room, a, cid)).isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void 한_메시지에_사진_두_장을_붙이면_제약_위반이다() {
		// given
		long a = user("가");
		long room = room(a, user("나"));
		DmMedia first = save(room, a);
		first.attachMessage(88L);
		em.flush();
		DmMedia second = save(room, a);

		// when
		second.attachMessage(88L);

		// then
		assertThatThrownBy(() -> medias.flush()).isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void ready_unposted_only() {
		long a = user("가");
		long room = room(a, user("나"));
		DmMedia ready = save(room, a);
		ready.markReady(10, 10);
		DmMedia posted = save(room, a);
		posted.markReady(10, 10);
		posted.attachMessage(5L);
		save(room, a).markProcessing();
		em.flush();
		em.clear();

		assertThat(medias.findReadyUnpostedIds(PageRequest.of(0, 50))).containsExactly(ready.getId());
	}

	@Test
	void failed_unnotified_only() {
		long a = user("가");
		long room = room(a, user("나"));
		DmMedia failed = save(room, a);
		failed.markFailed();
		DmMedia notified = save(room, a);
		notified.markFailed();
		notified.markFailureNotified();
		save(room, a).markProcessing();
		em.flush();
		em.clear();

		assertThat(medias.findFailedUnnotifiedIds(PageRequest.of(0, 50))).containsExactly(failed.getId());
	}

	@Test
	void count_last_24h() {
		long a = user("가");
		long room = room(a, user("나"));
		save(room, a);
		save(room, a);
		DmMedia old = save(room, a);
		Instant now = clock.instant();
		em.createNativeQuery("update dm_media set created_at = ?1 where id = ?2")
				.setParameter(1, java.sql.Timestamp.from(now.minus(Duration.ofHours(25))))
				.setParameter(2, old.getId()).executeUpdate();
		em.clear();

		assertThat(medias.countByUploaderIdAndCreatedAtAfter(a, now.minus(Duration.ofHours(24)))).isEqualTo(2);
	}

	@Test
	void status_created_before_and_by_uploader_and_message() {
		long a = user("가");
		long room = room(a, user("나"));
		DmMedia media = save(room, a);
		media.attachMessage(77L);
		em.flush();
		em.clear();

		assertThat(medias.findIdsByStatusCreatedBefore(DmMediaStatus.UPLOADING, clock.instant().plusSeconds(60)))
				.contains(media.getId());
		assertThat(medias.findIdsByStatusCreatedBefore(DmMediaStatus.READY, clock.instant().plusSeconds(60)))
				.doesNotContain(media.getId());
		assertThat(medias.findIdsByUploaderIdAndStatusIn(a, List.of(DmMediaStatus.UPLOADING)))
				.containsExactly(media.getId());
		assertThat(medias.findIdByMessageId(77L)).contains(media.getId());
		assertThat(medias.findByIdForUpdate(media.getId())).isPresent();
	}
}
