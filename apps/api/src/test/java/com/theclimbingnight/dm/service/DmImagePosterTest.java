package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.moderation.entity.UserBlock;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/** 게시기가 사진마다 커밋한 결과를 실제 DB(H2)에서 다시 읽어 확인한다. 만든 행은 끝에 지운다. */
@SpringBootTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@RecordApplicationEvents
class DmImagePosterTest {

	@Autowired DmImagePoster poster;
	@MockitoSpyBean DmMessageWriter writer;
	@MockitoSpyBean MediaJobScheduler scheduler;
	@Autowired DmRoomCommandService roomCommands;
	@Autowired UserService userService;
	@Autowired UserRepository users;
	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired DmMediaRepository medias;
	@Autowired MediaJobRepository jobs;
	@Autowired UserBlockRepository blocks;
	@Autowired TransactionTemplate tx;
	@Autowired Clock clock;
	@Autowired ApplicationEvents events;

	private DmImageFixture fx;
	private User alice;
	private User bob;

	@BeforeEach
	void setUp() {
		fx = new DmImageFixture(users, rooms, members, messages, medias, jobs, blocks, clock);
		alice = fx.user("사진게시A");
		bob = fx.user("사진게시B");
	}

	@AfterEach
	void tearDown() {
		fx.cleanUp();
	}

	private List<DmImageFailedEvent> failedEvents() {
		return events.stream(DmImageFailedEvent.class).toList();
	}

	private void assertDropped(DmRoom room, DmMedia media) {
		DmMedia reloaded = fx.reload(media);
		assertThat(reloaded.getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(reloaded.getMessageId()).isNull();
		assertThat(fx.messagesOf(room)).noneMatch(m -> m.getType() == DmMessageType.IMAGE);
		assertThat(fx.jobsOf(media)).extracting(MediaJob::getKind)
				.containsExactlyInAnyOrder(MediaJobKind.DELETE_MEDIA, MediaJobKind.PURGE_ORIGINAL);
		assertThat(failedEvents()).containsExactly(new DmImageFailedEvent(room.getId(), media.getId(),
				media.getUploaderId(), media.getClientMessageId()));
	}

	@Test
	void READY_사진은_같은_clientMessageId의_IMAGE_메시지가_되고_방의_마지막_메시지가_된다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);

		// when
		int posted = poster.publishReady();

		// then
		assertThat(posted).isEqualTo(1);
		List<DmMessage> list = fx.messagesOf(room);
		assertThat(list).hasSize(1);
		DmMessage message = list.get(0);
		assertThat(message.getType()).isEqualTo(DmMessageType.IMAGE);
		assertThat(message.getSenderId()).isEqualTo(alice.getId());
		assertThat(message.getMediaId()).isEqualTo(media.getId());
		assertThat(message.getClientMessageId()).isEqualTo(media.getClientMessageId());
		assertThat(fx.reload(media).getMessageId()).isEqualTo(message.getId());
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(rooms.findById(room.getId()).orElseThrow().getLastMessageId()).isEqualTo(message.getId());
		assertThat(events.stream(DmMessageCreatedEvent.class))
				.containsExactly(new DmMessageCreatedEvent(room.getId(), message.getId()));
		assertThat(failedEvents()).isEmpty();
	}

	@Test
	void 두_번_돌려도_메시지는_하나다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);

		// when
		poster.publishReady();
		int second = poster.publishReady();
		poster.publishOne(media.getId());

		// then
		assertThat(second).isZero();
		assertThat(fx.messagesOf(room)).hasSize(1);
	}

	@Test
	void 올린_사람이_나간_뒤면_사진을_버리고_실패를_알린다() {
		// given
		DmRoom room = fx.group(alice, bob);
		DmMedia media = fx.ready(room, alice);
		roomCommands.leave(alice.getId(), room.getId());
		events.clear();

		// when
		int posted = poster.publishReady();

		// then
		assertThat(posted).isZero();
		assertDropped(room, media);
	}

	@Test
	void 일대일에서_상대가_올린_사람을_차단했으면_버린다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);
		blocks.save(UserBlock.of(bob.getId(), alice.getId(), clock.instant()));

		// when
		poster.publishReady();

		// then
		assertDropped(room, media);
	}

	@Test
	void 일대일에서_올린_사람이_상대를_차단했어도_버린다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);
		blocks.save(UserBlock.of(alice.getId(), bob.getId(), clock.instant()));

		// when
		poster.publishReady();

		// then
		assertDropped(room, media);
	}

	@Test
	void 일대일_상대가_탈퇴했으면_버린다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);
		userService.withdraw(bob.getId());
		events.clear();

		// when
		poster.publishReady();

		// then
		assertDropped(room, media);
	}

	@Test
	void 단체방에서_다른_멤버가_올린_사람을_차단해도_게시한다() {
		// given
		User carol = fx.user("사진게시C");
		DmRoom room = fx.group(alice, bob, carol);
		DmMedia media = fx.ready(room, alice);
		blocks.save(UserBlock.of(bob.getId(), alice.getId(), clock.instant()));

		// when
		int posted = poster.publishReady();

		// then
		assertThat(posted).isEqualTo(1);
		assertThat(fx.reload(media).getMessageId()).isNotNull();
		assertThat(failedEvents()).isEmpty();
	}

	@Test
	void 같은_clientMessageId의_글이_다른_방에_이미_있으면_버린다() {
		// given: 글 보내기와 사진 시작이 서로 다른 방 잠금으로 동시에 같은 값을 썼다
		DmRoom room = fx.direct(alice, bob);
		DmRoom other = fx.group(alice, bob);
		String clientId = UUID.randomUUID().toString();
		DmMedia media = fx.ready(room, alice, clientId);
		tx.executeWithoutResult(s -> writer.append(rooms.findByIdForUpdate(other.getId()).orElseThrow(),
				DmMessage.text(other.getId(), alice.getId(), "글", clientId)));
		events.clear();

		// when
		int posted = poster.publishReady();

		// then
		assertThat(posted).isZero();
		assertDropped(room, media);
	}

	@Test
	void FAILED_사진은_한_번만_알린다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.failed(room, alice);

		// when
		int first = poster.notifyFailed();
		int second = poster.notifyFailed();

		// then
		assertThat(first).isEqualTo(1);
		assertThat(second).isZero();
		assertThat(fx.reload(media).isFailureNotified()).isTrue();
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.FAILED);
		assertThat(failedEvents()).containsExactly(new DmImageFailedEvent(room.getId(), media.getId(),
				alice.getId(), media.getClientMessageId()));
	}

	@Test
	void 한_사진에서_예외가_나도_다음_사진은_게시한다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia broken = fx.ready(room, alice);
		DmMedia fine = fx.ready(room, alice);
		doThrow(new IllegalStateException("boom")).when(writer).append(any(),
				argThat(m -> m != null && broken.getId().equals(m.getMediaId())));

		// when
		poster.run();

		// then
		assertThat(fx.reload(broken).getMessageId()).isNull();
		assertThat(fx.reload(broken).getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(fx.reload(fine).getMessageId()).isNotNull();
		assertThat(fx.messagesOf(room)).hasSize(1);
	}
	private void failPosting(DmMedia broken) {
		doThrow(new IllegalStateException("boom")).when(writer).append(any(),
				argThat(m -> m != null && broken.getId().equals(m.getMediaId())));
	}

	@Test
	void 게시가_네_번_연속_예외면_아직_READY로_둔다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia broken = fx.ready(room, alice);
		failPosting(broken);

		// when
		for (int i = 0; i < DmImagePoster.MAX_POST_FAILURES - 1; i++) {
			poster.publishReady();
		}

		// then
		assertThat(fx.reload(broken).getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(fx.jobsOf(broken)).isEmpty();
		assertThat(failedEvents()).isEmpty();
	}

	@Test
	void 게시가_다섯_번째_예외면_사진을_버리고_다른_사진은_게시한다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmRoom other = fx.group(alice, bob);
		DmMedia broken = fx.ready(room, alice);
		DmMedia fine = fx.ready(other, alice);
		failPosting(broken);

		// when
		for (int i = 0; i < DmImagePoster.MAX_POST_FAILURES; i++) {
			poster.publishReady();
		}

		// then
		assertDropped(room, broken);
		assertThat(fx.reload(fine).getMessageId()).isNotNull();
	}

	@Test
	void 버리기가_예외면_다음_실행에서_다시_버린다() {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia broken = fx.ready(room, alice);
		failPosting(broken);
		doThrow(new IllegalStateException("drop boom")).doCallRealMethod().when(scheduler)
				.onDmMediaDropped(argThat(m -> m != null && broken.getId().equals(m.getId())));

		// when
		for (int i = 0; i < DmImagePoster.MAX_POST_FAILURES; i++) {
			poster.publishReady();
		}
		DmMediaStatus afterFailedDrop = fx.reload(broken).getStatus();
		poster.publishReady();

		// then
		assertThat(afterFailedDrop).isEqualTo(DmMediaStatus.READY);
		assertDropped(room, broken);
	}
}
