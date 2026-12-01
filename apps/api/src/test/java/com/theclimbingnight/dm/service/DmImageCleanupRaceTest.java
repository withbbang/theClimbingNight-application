package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 탈퇴 정리와 워커의 원본 기록이 겹칠 때 정리가 낡은 사진 정보를 쓰지 않는지 두 스레드로 확인한다. 워커가 dm_media 잠금을 쥔 채
 * 래치로 서 있는 동안 탈퇴가 잠그기 전 조회를 마치고 잠금을 기다리게 한 뒤, 워커가 원본 경로를 커밋하게 풀어 준다.
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:dm-image-cleanup-race;MODE=MySQL;LOCK_TIMEOUT=10000;DB_CLOSE_DELAY=-1")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DmImageCleanupRaceTest {

	private static final long WAIT_SECONDS = 20;
	/** 기다리는 쪽이 이 시간 안에 끝나면 잠금에 걸리지 않은 것이다. */
	private static final long BLOCKED_MILLIS = 500;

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
		alice = fx.user("정리경합A");
		bob = fx.user("정리경합B");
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

	private static void assertBlocked(CompletableFuture<?> waiting) throws Exception {
		try {
			waiting.get(BLOCKED_MILLIS, TimeUnit.MILLISECONDS);
			throw new AssertionError("잠금을 기다리지 않고 끝났다");
		} catch (TimeoutException expected) {
			// 잠금에 걸렸다.
		}
	}

	private DmMedia processing(DmRoom room) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = DmMedia.start(room.getId(), alice.getId(), UUID.randomUUID().toString(),
				"uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 1000);
		media.markProcessing();
		return medias.save(media);
	}

	@Test
	void 워커가_잠금을_쥔_동안_시작한_탈퇴_정리는_워커가_남긴_원본_경로를_지우지_않는다() throws Exception {
		// given: 워커가 사진 행을 잠그고 원본 경로를 기록하기 직전에 서 있다
		DmRoom room = fx.direct(alice, bob);
		DmMedia media = processing(room);
		String originalPath = "dm/originals/" + media.getId() + ".jpg";
		CompletableFuture<Void> worker = CompletableFuture.runAsync(() -> tx.executeWithoutResult(s -> {
			DmMedia locked = medias.findByIdForUpdate(media.getId()).orElseThrow();
			hold();
			locked.recordOriginal(originalPath);
		}));
		assertThat(held.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();

		// when: 탈퇴 정리는 잠그기 전 조회를 마치고 사진 행 잠금을 기다린다
		CompletableFuture<Void> withdrawing = CompletableFuture.runAsync(() -> userService.withdraw(alice.getId()));
		assertBlocked(withdrawing);
		release.countDown();
		worker.get(WAIT_SECONDS, TimeUnit.SECONDS);
		withdrawing.get(WAIT_SECONDS, TimeUnit.SECONDS);

		// then: 정리됐고 원본 경로가 남아 있어 원본 삭제 작업이 지울 수 있다
		DmMedia reloaded = fx.reload(media);
		assertThat(reloaded.getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		assertThat(reloaded.getOriginalPath()).isEqualTo(originalPath);
		assertThat(fx.jobsOf(media)).extracting(MediaJob::getKind).contains(MediaJobKind.PURGE_ORIGINAL);
	}
}
