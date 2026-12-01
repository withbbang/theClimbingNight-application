package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.config.JpaAuditingConfig;
import com.theclimbingnight.common.config.RandomConfig;
import com.theclimbingnight.dm.dto.DmImageStartRequest;
import com.theclimbingnight.dm.dto.DmImageStatusResponse;
import com.theclimbingnight.dm.dto.DmImageUploadResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.media.storage.PresignedUpload;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.net.URI;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** 실제 DB(H2)로 사진 행·작업 행을 확인한다. R2는 모킹한다. */
@DataJpaTest
@Import({JpaAuditingConfig.class, RandomConfig.class, DmImageServiceTest.TestBeans.class, DmImageService.class,
		DmSendGuard.class, DmAccess.class, DmRateLimiter.class, DmImageUrls.class, MediaJobScheduler.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DmImageServiceTest {

	private static final Instant START = Instant.parse("2026-12-01T03:00:00Z");
	private static final long SIZE = 1_000_000L;

	@TestConfiguration
	static class TestBeans {
		@Bean
		Clock clock() {
			return new MutableClock(START);
		}

		@Bean
		MediaProperties mediaProperties() {
			return new MediaProperties(true, "acc", "key", "secret", "incoming", "public", "https://cdn.example",
					Path.of("/tmp/originals"));
		}
	}

	@MockitoBean MediaStorage storage;

	@Autowired DmImageService service;
	@Autowired DmRateLimiter limiter;
	@Autowired DmMediaRepository medias;
	@Autowired DmMessageRepository messages;
	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired UserRepository users;
	@Autowired UserBlockRepository blocks;
	@Autowired MediaJobRepository jobs;
	@Autowired EntityManager em;
	@Autowired Clock clock;

	private long a;
	private long b;
	private long c;
	private long direct;
	private long group;

	@BeforeEach
	void setUp() {
		a = users.saveAndFlush(User.create("사진가")).getId();
		b = users.saveAndFlush(User.create("사진나")).getId();
		c = users.saveAndFlush(User.create("사진다")).getId();
		direct = rooms.saveAndFlush(DmRoom.direct(a, b, a)).getId();
		join(direct, a, 0);
		join(direct, b, 0);
		group = rooms.saveAndFlush(DmRoom.group("사진방", a)).getId();
		join(group, a, 0);
		join(group, b, 0);
		join(group, c, 0);
		given(storage.presignUpload(anyString(), eq("image/jpeg"), anyLong(), any(Duration.class)))
				.willAnswer(inv -> new PresignedUpload("https://r2/put/" + inv.getArgument(0),
						Map.of("Content-Type", "image/jpeg"), clock.instant().plus(Duration.ofMinutes(15))));
		given(storage.presignPrivateGet(anyString(), any(Duration.class)))
				.willAnswer(inv -> URI.create("https://r2/get/" + inv.getArgument(0)));
	}

	private DmRoomMember join(long roomId, long userId, long visibleFrom) {
		return members.saveAndFlush(DmRoomMember.join(roomId, userId, visibleFrom, clock.instant()));
	}

	private static String cid() {
		return UUID.randomUUID().toString();
	}

	private static DmImageStartRequest request(String cid) {
		return new DmImageStartRequest(cid, "image/jpeg", SIZE);
	}

	private static void assertCode(Runnable call, ErrorCode code) {
		assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(code));
	}

	private List<MediaJob> jobsOf(long mediaId) {
		return jobs.findAll().stream()
				.filter(j -> j.getTargetType() == MediaTargetType.DM_MEDIA && j.getTargetId() == mediaId).toList();
	}

	/** 게시기가 한 일을 흉내 낸다: READY + IMAGE 메시지 + message_id. */
	private DmMessage post(DmMedia media) {
		DmMedia managed = medias.findById(media.getId()).orElseThrow();
		managed.markReady(1080, 810);
		DmMessage message = messages.saveAndFlush(
				DmMessage.image(managed.getRoomId(), managed.getUploaderId(), managed.getId(), managed.getClientMessageId()));
		managed.attachMessage(message.getId());
		medias.flush();
		return message;
	}

	private DmMedia processing(long roomId, long uploader) {
		DmImageUploadResponse started = service.start(uploader, roomId, request(cid()));
		given(storage.uploadedSize(anyString())).willReturn(OptionalLong.of(SIZE));
		service.complete(uploader, started.mediaId());
		return medias.findById(started.mediaId()).orElseThrow();
	}

	@Test
	void 시작하면_UPLOADING_행과_PUT_주소를_준다() {
		// when
		DmImageUploadResponse response = service.start(a, direct, request(cid()));

		// then
		DmMedia media = medias.findById(response.mediaId()).orElseThrow();
		assertThat(response.status()).isEqualTo("UPLOADING");
		assertThat(response.url()).isEqualTo("https://r2/put/" + media.getUploadKey());
		assertThat(response.headers()).containsEntry("Content-Type", "image/jpeg");
		assertThat(response.expiresAt()).isNotNull();
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.UPLOADING);
		assertThat(media.getUploadKey()).matches("uploads/[0-9a-f]{32}\\.jpg");
		String hex = media.getLargeKey().substring(3, 35);
		assertThat(media.getLargeKey()).matches("dm/[0-9a-f]{32}/l\\.webp");
		assertThat(media.getSmallKey()).isEqualTo("dm/" + hex + "/s.webp");
		assertThat(media.getByteSize()).isEqualTo(SIZE);
		verify(storage).presignUpload(media.getUploadKey(), "image/jpeg", SIZE, Duration.ofMinutes(15));
	}

	@Test
	void 같은_clientMessageId로_다시_시작하면_같은_사진을_주고_제한기를_거치지_않는다() {
		// given
		String cid = cid();
		DmImageUploadResponse first = service.start(a, direct, request(cid));
		for (int i = 0; i < DmRateLimiter.LIMIT - 1; i++) {
			limiter.acquire(a);
		}
		assertCode(() -> service.start(a, direct, request(cid())), ErrorCode.DM_RATE_LIMITED);

		// when
		DmImageUploadResponse again = service.start(a, direct, request(cid));

		// then
		assertThat(again.mediaId()).isEqualTo(first.mediaId());
		assertThat(again.status()).isEqualTo("UPLOADING");
		assertThat(again.url()).isEqualTo(first.url());
		assertThat(medias.findAll().stream().filter(m -> m.getUploaderId() == a)).hasSize(1);
	}

	@Test
	void 처리_중인_사진을_다시_시작하면_주소_없이_상태만_준다() {
		// given
		DmMedia media = processing(direct, a);

		// when
		DmImageUploadResponse again = service.start(a, direct, request(media.getClientMessageId()));

		// then
		assertThat(again.mediaId()).isEqualTo(media.getId());
		assertThat(again.status()).isEqualTo("PROCESSING");
		assertThat(again.url()).isNull();
		assertThat(again.headers()).isNull();
		assertThat(again.expiresAt()).isNull();
	}

	@Test
	void 같은_clientMessageId를_다른_방에_쓰면_400이다() {
		// given
		String cid = cid();
		service.start(a, direct, request(cid));

		// when / then
		assertCode(() -> service.start(a, group, request(cid)), ErrorCode.COMMON_VALIDATION_FAILED);
	}

	@Test
	void 같은_값의_글_메시지가_있으면_400이다() {
		// given
		String cid = cid();
		messages.saveAndFlush(DmMessage.text(direct, a, "안녕", cid));

		// when / then
		assertCode(() -> service.start(a, direct, request(cid)), ErrorCode.COMMON_VALIDATION_FAILED);
	}

	@Test
	void 하루_200장이_차면_429이고_24시간이_지나면_다시_된다() {
		// given
		for (int i = 0; i < DmImageService.DAILY_LIMIT; i++) {
			String hex = UUID.randomUUID().toString().replace("-", "");
			medias.save(DmMedia.start(direct, a, cid(), "uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp",
					"dm/" + hex + "/s.webp", SIZE));
		}
		medias.flush();

		// when / then
		assertCode(() -> service.start(a, direct, request(cid())), ErrorCode.DM_RATE_LIMITED);
		clock_advance(Duration.ofHours(24).plusSeconds(1));
		assertThat(service.start(a, direct, request(cid())).status()).isEqualTo("UPLOADING");
	}

	@Test
	void 나간_방이면_404다() {
		// given
		members.findByRoomIdAndUserId(group, a).orElseThrow().leave(0, clock.instant());
		members.flush();

		// when / then
		assertCode(() -> service.start(a, group, request(cid())), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void 일대일에서_차단했으면_403이다() {
		// given
		blocks.saveAndFlush(UserBlock.of(b, a, clock.instant()));

		// when / then
		assertCode(() -> service.start(a, direct, request(cid())), ErrorCode.DM_CANNOT_SEND);
	}

	@Test
	void 일대일_상대가_탈퇴했으면_403이다() {
		// given
		users.findById(b).orElseThrow().withdraw(clock.instant());
		users.flush();

		// when / then
		assertCode(() -> service.start(a, direct, request(cid())), ErrorCode.DM_CANNOT_SEND);
	}

	@Test
	void 단체방에서는_내가_차단한_사람이_있어도_시작된다() {
		// given
		blocks.saveAndFlush(UserBlock.of(a, c, clock.instant()));

		// when
		DmImageUploadResponse response = service.start(a, group, request(cid()));

		// then
		assertThat(response.status()).isEqualTo("UPLOADING");
	}

	@Test
	void 올라간_크기가_다르면_complete가_409다() {
		// given
		DmImageUploadResponse started = service.start(a, direct, request(cid()));
		given(storage.uploadedSize(anyString())).willReturn(OptionalLong.of(SIZE - 1));

		// when / then
		assertCode(() -> service.complete(a, started.mediaId()), ErrorCode.DM_IMAGE_UPLOAD_INCOMPLETE);
		given(storage.uploadedSize(anyString())).willReturn(OptionalLong.empty());
		assertCode(() -> service.complete(a, started.mediaId()), ErrorCode.DM_IMAGE_UPLOAD_INCOMPLETE);
		assertThat(medias.findById(started.mediaId()).orElseThrow().getStatus()).isEqualTo(DmMediaStatus.UPLOADING);
	}

	@Test
	void complete하면_PROCESSING이고_처리_작업이_한_줄_생긴다() {
		// given
		DmImageUploadResponse started = service.start(a, direct, request(cid()));
		given(storage.uploadedSize(anyString())).willReturn(OptionalLong.of(SIZE));

		// when
		DmImageStatusResponse response = service.complete(a, started.mediaId());

		// then
		assertThat(response.status()).isEqualTo("PROCESSING");
		assertThat(response.messageId()).isNull();
		assertThat(response.image()).isNull();
		jobs.flush();
		assertThat(jobsOf(started.mediaId())).singleElement().satisfies(job -> {
			assertThat(job.getKind()).isEqualTo(MediaJobKind.PROCESS);
			assertThat(job.getLane()).isEqualTo(MediaJobLane.MAIN);
		});
	}

	@Test
	void complete를_두_번_하면_두_번째는_상태만_준다() {
		// given
		DmMedia media = processing(direct, a);

		// when
		DmImageStatusResponse again = service.complete(a, media.getId());

		// then
		assertThat(again.status()).isEqualTo("PROCESSING");
		jobs.flush();
		assertThat(jobsOf(media.getId())).hasSize(1);
	}

	@Test
	void 남의_사진을_complete하면_404다() {
		// given
		DmImageUploadResponse started = service.start(a, direct, request(cid()));

		// when / then
		assertCode(() -> service.complete(b, started.mediaId()), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void 올린_사람은_처리_중_상태를_본다() {
		// given
		DmMedia media = processing(group, a);

		// when
		DmImageStatusResponse status = service.status(a, media.getId());

		// then
		assertThat(status.status()).isEqualTo("PROCESSING");
		assertThat(status.image()).isNull();
	}

	@Test
	void 다른_멤버는_메시지가_생기기_전이면_404다() {
		// given
		DmMedia media = processing(group, a);

		// when / then
		assertCode(() -> service.status(b, media.getId()), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void 게시된_뒤_보이는_메시지면_다른_멤버도_사진_주소를_받는다() {
		// given
		DmMedia media = processing(group, a);
		DmMessage message = post(media);

		// when
		DmImageStatusResponse status = service.status(b, media.getId());

		// then
		assertThat(status.status()).isEqualTo("READY");
		assertThat(status.messageId()).isEqualTo(message.getId());
		assertThat(status.image()).isNotNull();
		assertThat(status.image().largeUrl()).isEqualTo("https://r2/get/" + media.getLargeKey());
		assertThat(status.image().smallUrl()).isEqualTo("https://r2/get/" + media.getSmallKey());
		assertThat(status.image().width()).isEqualTo(1080);
	}

	@Test
	void 숨긴_메시지면_다른_멤버는_404이고_올린_사람은_주소_없이_본다() {
		// given
		DmMedia media = processing(group, a);
		DmMessage message = post(media);
		messages.findById(message.getId()).orElseThrow().hide(true);
		messages.flush();

		// when / then
		assertCode(() -> service.status(b, media.getId()), ErrorCode.COMMON_NOT_FOUND);
		DmImageStatusResponse mine = service.status(a, media.getId());
		assertThat(mine.status()).isEqualTo("READY");
		assertThat(mine.image()).isNull();
	}

	@Test
	void 초대되기_전_메시지면_404다() {
		// given
		DmMedia media = processing(group, a);
		DmMessage message = post(media);
		long late = users.saveAndFlush(User.create("사진라")).getId();
		join(group, late, message.getId());

		// when / then
		assertCode(() -> service.status(late, media.getId()), ErrorCode.COMMON_NOT_FOUND);
	}

	@Test
	void 방_멤버가_아니면_status가_404다() {
		// given
		DmMedia media = processing(direct, a);
		post(media);

		// when / then
		assertCode(() -> service.status(c, media.getId()), ErrorCode.COMMON_NOT_FOUND);
	}

	private void clock_advance(Duration duration) {
		((MutableClock) clock).advance(duration);
	}
}
