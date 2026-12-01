package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.time.Clock;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 게시기와 나가기·탈퇴·다른 게시기가 실제 행 잠금으로 직렬화되는지 두 스레드로 확인한다. 한쪽을 잠금을 쥔 채 래치로 세우고,
 * 다른 쪽이 잠금을 기다리는지(시간 안에 안 끝남) 본 뒤 풀어 준다. 잠금 대기가 길어도 실패하지 않게 별도 DB에 LOCK_TIMEOUT을 둔다.
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:dm-image-race;MODE=MySQL;LOCK_TIMEOUT=10000;DB_CLOSE_DELAY=-1")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DmImagePosterRaceTest {

	private static final long WAIT_SECONDS = 20;
	/** 기다리는 쪽이 이 시간 안에 끝나면 잠금에 걸리지 않은 것이다. */
	private static final long BLOCKED_MILLIS = 500;

	@Autowired DmImagePoster poster;
	@MockitoSpyBean DmMessageWriter writer;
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

	private DmImageFixture fx;
	private User alice;
	private User bob;
	private final CountDownLatch held = new CountDownLatch(1);
	private final CountDownLatch release = new CountDownLatch(1);

	@BeforeEach
	void setUp() {
		fx = new DmImageFixture(users, rooms, members, messages, medias, jobs, blocks, clock);
		alice = fx.user("사진경합A");
		bob = fx.user("사진경합B");
	}

	@AfterEach
	void tearDown() {
		release.countDown();
		fx.cleanUp();
	}

	private void hold() {
		held.countDown();
		try {
			assertThat(release.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		} catch (InterruptedException e) {
			throw new IllegalStateException(e);
		}
	}

	/** 사진 메시지를 쓰기 직전(방 잠금을 쥔 상태)에 게시기를 세운다. */
	private void pausePosterBeforeAppend() {
		doAnswer(invocation -> {
			hold();
			return invocation.callRealMethod();
		}).when(writer).append(any(), argThat(m -> m != null && m.getType() == DmMessageType.IMAGE));
	}

	private static void assertBlocked(CompletableFuture<?> waiting) throws Exception {
		try {
			waiting.get(BLOCKED_MILLIS, TimeUnit.MILLISECONDS);
			throw new AssertionError("잠금을 기다리지 않고 끝났다");
		} catch (TimeoutException expected) {
			// 잠금에 걸렸다.
		}
	}

	@Test
	void 나가기가_방_잠금을_쥔_동안_시작한_게시는_나가기_뒤에_사진을_버린다() throws Exception {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);
		CompletableFuture<Void> leaving = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			rooms.findByIdForUpdate(room.getId()).orElseThrow();
			hold();
			roomCommands.leave(alice.getId(), room.getId());
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();

		// when
		CompletableFuture<Void> posting = CompletableFuture.runAsync(() -> poster.publishOne(media.getId()));
		assertBlocked(posting);
		release.countDown();
		leaving.get(WAIT_SECONDS, TimeUnit.SECONDS);
		posting.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(fx.reload(media).getMessageId()).isNull();
		assertThat(fx.messagesOf(room)).isEmpty();
	}

	@Test
	void 게시가_방_잠금을_쥔_동안_시작한_나가기는_사진_메시지_뒤에_나감_메시지를_남긴다() throws Exception {
		// given
		DmRoom room = fx.group(alice, bob);
		DmMedia media = fx.ready(room, alice);
		pausePosterBeforeAppend();
		CompletableFuture<Void> posting = CompletableFuture.runAsync(() -> poster.publishOne(media.getId()));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();

		// when
		CompletableFuture<Void> leaving = CompletableFuture
				.runAsync(() -> roomCommands.leave(alice.getId(), room.getId()));
		assertBlocked(leaving);
		release.countDown();
		posting.get(WAIT_SECONDS, TimeUnit.SECONDS);
		leaving.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then
		List<DmMessage> list = fx.messagesOf(room);
		assertThat(list).hasSize(2);
		assertThat(list.get(0).getType()).isEqualTo(DmMessageType.IMAGE);
		assertThat(list.get(0).getMediaId()).isEqualTo(media.getId());
		assertThat(list.get(1).getType()).isEqualTo(DmMessageType.SYSTEM);
		assertThat(list.get(1).getSystemPayload().kind()).isEqualTo(DmSystemKind.LEFT);
		assertThat(fx.reload(media).getMessageId()).isEqualTo(list.get(0).getId());
	}

	@Test
	void 탈퇴가_사용자_잠금을_쥔_동안_시작한_게시는_탈퇴_뒤에_사진을_버린다() throws Exception {
		// given
		DmRoom room = fx.group(alice, bob);
		DmMedia media = fx.ready(room, alice);
		CompletableFuture<Void> withdrawing = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			users.findByIdForUpdate(alice.getId()).orElseThrow();
			hold();
			userService.withdraw(alice.getId());
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();

		// when
		CompletableFuture<Void> posting = CompletableFuture.runAsync(() -> poster.publishOne(media.getId()));
		assertBlocked(posting);
		release.countDown();
		withdrawing.get(WAIT_SECONDS, TimeUnit.SECONDS);
		posting.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: 탈퇴가 남긴 나감 메시지만 있고 사진 메시지는 없다
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(fx.messagesOf(room)).noneMatch(m -> m.getType() == DmMessageType.IMAGE);
	}

	@Test
	void 같은_사진을_두_게시기가_동시에_게시해도_메시지는_하나다() throws Exception {
		// given
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = fx.ready(room, alice);
		pausePosterBeforeAppend();
		CompletableFuture<Void> first = CompletableFuture.runAsync(() -> poster.publishOne(media.getId()));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();

		// when: 두 번째는 첫 번째가 세워진 래치를 이미 지나 있으므로 세워지지 않고 잠금만 기다린다
		CompletableFuture<Void> second = CompletableFuture.runAsync(() -> poster.publishOne(media.getId()));
		assertBlocked(second);
		release.countDown();
		first.get(WAIT_SECONDS, TimeUnit.SECONDS);
		second.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then
		List<DmMessage> list = fx.messagesOf(room);
		assertThat(list).hasSize(1);
		assertThat(fx.reload(media).getMessageId()).isEqualTo(list.get(0).getId());
		assertThat(fx.reload(media).getStatus()).isEqualTo(DmMediaStatus.READY);
	}
}
