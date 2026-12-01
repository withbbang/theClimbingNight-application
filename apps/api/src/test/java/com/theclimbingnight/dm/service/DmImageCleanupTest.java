package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;

import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobStatus;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.moderation.dto.ReportTargetActionRequest.Action;
import com.theclimbingnight.moderation.entity.Report;
import com.theclimbingnight.moderation.entity.ReportReason;
import com.theclimbingnight.moderation.entity.ReportTargetType;
import com.theclimbingnight.moderation.repository.ReportRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.moderation.service.ModerationService;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import com.theclimbingnight.user.service.UserService;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/** 지우기·신고 처리·탈퇴가 사진을 언제 정리하는지 커밋된 결과로 확인한다. 만든 행은 끝에 지운다. */
@SpringBootTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DmImageCleanupTest {

	@MockitoBean MediaStorage storage;
	@Autowired DmMessageCommandService commands;
	@Autowired ModerationService moderation;
	@Autowired UserService userService;
	@Autowired UserRepository users;
	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired DmMediaRepository medias;
	@Autowired MediaJobRepository jobs;
	@Autowired UserBlockRepository blocks;
	@Autowired ReportRepository reports;
	@Autowired UserAvatars avatars;
	@Autowired TransactionTemplate tx;
	@Autowired Clock clock;

	private DmImageFixture fx;
	private User alice;
	private User bob;
	private DmRoom room;
	private final List<Long> reportIds = new ArrayList<>();

	@BeforeEach
	void setUp() {
		given(storage.presignPrivateGet(anyString(), any(Duration.class)))
				.willAnswer(inv -> URI.create("https://r2/get/" + inv.getArgument(0)));
		fx = new DmImageFixture(users, rooms, members, messages, medias, jobs, blocks, clock);
		alice = fx.user("정리A");
		bob = fx.user("정리B");
		room = fx.direct(alice, bob);
	}

	@AfterEach
	void tearDown() {
		reports.deleteAllById(reportIds);
		fx.cleanUp();
	}

	/** 게시기가 한 일을 흉내 낸다: READY 사진 + IMAGE 메시지 + message_id. */
	private DmMessage posted(DmMedia media) {
		return tx.execute(s -> {
			DmMedia managed = medias.findById(media.getId()).orElseThrow();
			DmMessage message = messages.save(DmMessage.image(managed.getRoomId(), managed.getUploaderId(),
					managed.getId(), managed.getClientMessageId()));
			managed.attachMessage(message.getId());
			return message;
		});
	}

	private void report(DmMessage message) {
		reportIds.add(reports.save(Report.open(bob.getId(), ReportTargetType.DM_MESSAGE, message.getId(),
				ReportReason.SPAM, null)).getId());
	}

	private DmAdminMessageResponse adminView(DmMessage message) {
		MediaProperties props = new MediaProperties(true, "acc", "key", "secret", "incoming", "public",
				"https://cdn.example", null);
		DmMessageMapper mapper = new DmMessageMapper(users, avatars, medias, new DmImageUrls(storage, props, clock));
		return tx.execute(s -> mapper.toAdminResponses(
				List.of(messages.findById(message.getId()).orElseThrow())).get(0));
	}

	private void assertDropped(DmMedia media) {
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(fx.jobsOf(media)).extracting(MediaJob::getKind)
				.containsExactlyInAnyOrder(MediaJobKind.DELETE_MEDIA, MediaJobKind.PURGE_ORIGINAL);
	}

	private void assertKept(DmMedia media) {
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(fx.jobsOf(media)).isEmpty();
	}

	@Test
	void 신고_없는_사진_메시지를_지우면_사진이_정리되고_운영진_응답에_image가_없다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		assertThat(adminView(message).image()).isNotNull();

		commands.delete(alice.getId(), message.getId());

		assertDropped(media);
		assertThat(adminView(message).image()).isNull();
	}

	@Test
	void OPEN_신고가_있으면_지워도_사진이_남고_운영진은_5분_주소를_본다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		report(message);

		commands.delete(alice.getId(), message.getId());

		assertKept(media);
		assertThat(adminView(message).image()).isNotNull();
	}

	@Test
	void 지운_사진_메시지의_신고를_DISMISS하면_정리된다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		report(message);
		commands.delete(alice.getId(), message.getId());

		moderation.act(alice.getId(), ReportTargetType.DM_MESSAGE, message.getId(), Action.DISMISS);

		assertDropped(media);
	}

	@Test
	void 지운_사진_메시지의_신고를_RESTORE하면_정리된다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		report(message);
		commands.delete(alice.getId(), message.getId());

		moderation.act(alice.getId(), ReportTargetType.DM_MESSAGE, message.getId(), Action.RESTORE);

		assertDropped(media);
	}

	@Test
	void 확정_숨김_뒤_보낸_사람이_지워도_사진이_남는다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		report(message);
		moderation.act(alice.getId(), ReportTargetType.DM_MESSAGE, message.getId(), Action.HIDE);

		commands.delete(alice.getId(), message.getId());

		assertKept(media);
	}

	@Test
	void 지우지_않은_사진의_신고를_DISMISS해도_그대로다() {
		DmMedia media = fx.ready(room, alice);
		DmMessage message = posted(media);
		report(message);

		moderation.act(alice.getId(), ReportTargetType.DM_MESSAGE, message.getId(), Action.DISMISS);

		assertKept(media);
	}

	@Test
	void 글_메시지를_지워도_사진_정리는_일어나지_않는다() {
		DmMessage text = tx.execute(s -> messages.save(
				DmMessage.text(room.getId(), alice.getId(), "글", UUID.randomUUID().toString())));

		commands.delete(alice.getId(), text.getId());

		assertThat(messages.findById(text.getId()).orElseThrow().isDeleted()).isTrue();
		assertThat(jobs.findAll().stream().filter(j -> j.getTargetType() == MediaTargetType.DM_MEDIA
				&& medias.findById(j.getTargetId()).map(m -> m.getRoomId() == room.getId()).orElse(false)))
				.isEmpty();
	}

	@Test
	void 탈퇴하면_게시되지_않은_사진은_정리되고_게시된_사진은_남는다() {
		DmMedia uploading = tx.execute(s -> medias.save(newMedia(0)));
		DmMedia processing = tx.execute(s -> medias.save(newMedia(1)));
		DmMedia unposted = fx.ready(room, alice);
		DmMedia postedMedia = fx.ready(room, alice);
		posted(postedMedia);
		DmMedia failed = fx.failed(room, alice);
		tx.executeWithoutResult(s -> jobs.save(MediaJob.queue(MediaJobKind.PROCESS, MediaTargetType.DM_MEDIA,
				processing.getId(), clock.instant())));

		userService.withdraw(alice.getId());

		assertDropped(uploading);
		assertThat(fx.reload(processing).getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(fx.jobsOf(processing)).extracting(MediaJob::getKind, MediaJob::getStatus)
				.contains(org.assertj.core.groups.Tuple.tuple(MediaJobKind.PROCESS, MediaJobStatus.CANCELED));
		assertDropped(unposted);
		assertKept(postedMedia);
		assertThat(fx.reload(failed).getStatus()).isEqualTo(DmMediaStatus.FAILED);
	}

	private DmMedia newMedia(int step) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = DmMedia.start(room.getId(), alice.getId(), UUID.randomUUID().toString(),
				"uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 1000);
		if (step == 1) {
			media.markProcessing();
		}
		return media;
	}
}
