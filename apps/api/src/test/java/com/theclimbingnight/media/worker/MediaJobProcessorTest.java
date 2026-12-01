package com.theclimbingnight.media.worker;

import static com.theclimbingnight.media.worker.WorkerFixtures.NOW;
import static com.theclimbingnight.media.worker.WorkerFixtures.POST_ID;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;
import static org.mockito.BDDMockito.willThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostMediaStatus;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobStatus;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.profile.entity.ProfileImage;
import com.theclimbingnight.profile.entity.ProfileImageStatus;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;

@ExtendWith(MockitoExtension.class)
class MediaJobProcessorTest {

	@Mock MediaJobRepository jobs;
	@Mock PostRepository posts;
	@Mock PostMediaRepository mediaRepository;
	@Mock JobHandler processHandler;
	@Mock JobHandler quarantineHandler;
	@Mock JobHandler profileProcessHandler;
	@Mock ProfileImageRepository profileImages;
	@Mock com.theclimbingnight.dm.repository.DmMediaRepository dmMedias;
	@Mock JobHandler dmProcessHandler;
	@Mock com.theclimbingnight.media.job.MediaJobScheduler scheduler;
	@Mock com.theclimbingnight.user.repository.UserRepository users;

	private MediaJobProcessor processor;

	@BeforeEach
	void setUp() {
		lenient().when(processHandler.kind()).thenReturn(MediaJobKind.PROCESS);
		lenient().when(processHandler.targetType()).thenReturn(MediaTargetType.POST_MEDIA);
		lenient().when(quarantineHandler.kind()).thenReturn(MediaJobKind.QUARANTINE);
		lenient().when(quarantineHandler.targetType()).thenReturn(MediaTargetType.POST_MEDIA);
		lenient().when(profileProcessHandler.kind()).thenReturn(MediaJobKind.PROCESS);
		lenient().when(profileProcessHandler.targetType()).thenReturn(MediaTargetType.PROFILE_IMAGE);
		lenient().when(dmProcessHandler.kind()).thenReturn(MediaJobKind.PROCESS);
		lenient().when(dmProcessHandler.targetType()).thenReturn(MediaTargetType.DM_MEDIA);
		processor = new MediaJobProcessor(jobs,
				List.of(processHandler, quarantineHandler, profileProcessHandler, dmProcessHandler),
				new RetryPolicy(), posts, mediaRepository, profileImages, dmMedias, users, scheduler, WorkerFixtures.tx(),
				Clock.fixed(NOW, ZoneOffset.UTC));
	}

	private MediaJob givenClaimed(MediaJobKind kind, int attempts) {
		return givenClaimed(WorkerFixtures.job(kind, 11L, attempts));
	}

	private MediaJob givenClaimed(MediaJob job) {
		given(jobs.findClaimable(NOW, job.getLane(), PageRequest.of(0, 1))).willReturn(List.of(job.getId()));
		given(jobs.claim(job.getId(), NOW)).willReturn(1);
		given(jobs.findById(job.getId())).willReturn(Optional.of(job));
		return job;
	}

	@Test
	void 할_작업이_없으면_false다() {
		// given
		given(jobs.findClaimable(NOW, MediaJobLane.MAIN, PageRequest.of(0, 1))).willReturn(List.of());

		// when / then
		assertThat(processor.runNext(MediaJobLane.MAIN)).isFalse();
	}

	@Test
	void 성공하면_DONE이다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.QUARANTINE, 0);

		// when
		boolean worked = processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(worked).isTrue();
		verify(quarantineHandler).handle(job);
		verify(processHandler, never()).handle(any());
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.DONE);
	}

	@Test
	void 남이_먼저_가져간_작업은_처리하지_않는다() throws Exception {
		// given
		given(jobs.findClaimable(NOW, MediaJobLane.MAIN, PageRequest.of(0, 1))).willReturn(List.of(900L));
		given(jobs.claim(900L, NOW)).willReturn(0);

		// when
		boolean worked = processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(worked).isTrue();
		verify(processHandler, never()).handle(any());
		verify(quarantineHandler, never()).handle(any());
	}

	@Test
	void 예외가_나면_attempts가_늘고_다음_시각에_다시_QUEUED다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.PROCESS, 0);
		willThrow(new IllegalStateException("ffmpeg 종료 코드 1")).given(processHandler).handle(job);

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isEqualTo(1);
		assertThat(job.getNextRunAt()).isEqualTo(NOW.plus(Duration.ofMinutes(1)));
		assertThat(job.getLastError()).contains("ffmpeg 종료 코드 1");
	}

	@Test
	void 세_번째_실패면_FAILED이고_사진과_게시물도_FAILED다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.PROCESS, 2);
		willThrow(new IllegalStateException("변환 실패")).given(processHandler).handle(job);
		PostMedia media = WorkerFixtures.media(11L, PostMediaStatus.PROCESSING, "p/k11");
		Post post = WorkerFixtures.post(PostStatus.PENDING);
		given(mediaRepository.findById(11L)).willReturn(Optional.of(media));
		given(posts.findByIdForUpdate(POST_ID)).willReturn(Optional.of(post));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(job.getAttempts()).isEqualTo(3);
		assertThat(media.getStatus()).isEqualTo(PostMediaStatus.FAILED);
		assertThat(post.getStatus()).isEqualTo(PostStatus.FAILED);
	}

	@Test
	void 세_번째_실패라도_숨긴_글의_상태는_그대로다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.PROCESS, 2);
		willThrow(new IllegalStateException("변환 실패")).given(processHandler).handle(job);
		PostMedia media = WorkerFixtures.media(11L, PostMediaStatus.PROCESSING, "p/k11");
		Post post = WorkerFixtures.post(PostStatus.HIDDEN);
		given(mediaRepository.findById(11L)).willReturn(Optional.of(media));
		given(posts.findByIdForUpdate(POST_ID)).willReturn(Optional.of(post));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(media.getStatus()).isEqualTo(PostMediaStatus.FAILED);
		assertThat(post.getStatus()).isEqualTo(PostStatus.HIDDEN);
	}

	@Test
	void 격리_작업이_세_번째_실패하면_FAILED로_남고_사진은_그대로다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.QUARANTINE, 2);
		willThrow(new IllegalStateException("R2 503")).given(quarantineHandler).handle(job);

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(job.getLastError()).contains("R2 503");
		verify(mediaRepository, never()).findById(anyLong());
	}

	@Test
	void 시도_횟수를_다_쓴_작업은_실행하지_않고_FAILED다() throws Exception {
		// given: 처리 중 워커가 죽어 RUNNING에서 세 번 되돌려졌다
		MediaJob job = givenClaimed(MediaJobKind.QUARANTINE, 3);

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		verify(quarantineHandler, never()).handle(any());
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(job.getAttempts()).isEqualTo(4);
	}

	@Test
	void 대상_종류에_맞는_처리기로_보낸다() throws Exception {
		// given
		MediaJob job = givenClaimed(WorkerFixtures.profileJob(MediaJobKind.PROCESS, 7L, 0));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		verify(profileProcessHandler).handle(job);
		verify(processHandler, never()).handle(any());
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.DONE);
	}

	@Test
	void 처리기가_없는_종류_쌍이면_실패로_기록한다() throws Exception {
		// given: 프로필 사진에는 격리 처리기를 등록하지 않았다
		MediaJob job = givenClaimed(WorkerFixtures.profileJob(MediaJobKind.QUARANTINE, 7L, 0));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		verify(quarantineHandler, never()).handle(any());
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getLastError()).contains("처리기 없음");
	}

	@Test
	void 같은_종류_쌍의_처리기를_두_번_등록하면_거부한다() {
		// when / then
		org.assertj.core.api.Assertions.assertThatThrownBy(() -> new MediaJobProcessor(jobs,
				List.of(processHandler, processHandler), new RetryPolicy(), posts, mediaRepository, profileImages,
				dmMedias, users, scheduler, WorkerFixtures.tx(), Clock.fixed(NOW, ZoneOffset.UTC)))
				.isInstanceOf(IllegalStateException.class);
	}

	@Test
	void 프로필_처리가_최종_실패하면_프로필_사진만_FAILED이고_같은_id의_게시물_사진은_그대로다() throws Exception {
		// given: id 7인 게시물 사진과 프로필 사진이 함께 있다
		MediaJob job = givenClaimed(WorkerFixtures.profileJob(MediaJobKind.PROCESS, 7L, 2));
		willThrow(new IllegalStateException("변환 실패")).given(profileProcessHandler).handle(job);
		PostMedia media = WorkerFixtures.media(7L, PostMediaStatus.PROCESSING, "p/k7");
		lenient().when(mediaRepository.findById(7L)).thenReturn(Optional.of(media));
		ProfileImage image = WorkerFixtures.profileImage(7L, ProfileImageStatus.PROCESSING);
		given(profileImages.findUserIdById(7L)).willReturn(Optional.of(WorkerFixtures.USER_ID));
		given(profileImages.findByIdForUpdate(7L)).willReturn(Optional.of(image));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then: 사용자 행을 먼저 잠근다
		org.mockito.InOrder order = org.mockito.Mockito.inOrder(users, profileImages);
		order.verify(users).findByIdForUpdate(WorkerFixtures.USER_ID);
		order.verify(profileImages).findByIdForUpdate(7L);
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(image.getStatus()).isEqualTo(ProfileImageStatus.FAILED);
		assertThat(media.getStatus()).isEqualTo(PostMediaStatus.PROCESSING);
		verify(mediaRepository, never()).findById(anyLong());
		// NAS 원본이 남지 않게 정리 작업을 만든다(잠금 순서 안에서)
		verify(scheduler).onProfileImageDropped(image);
	}

	@Test
	void 프로필_처리가_최종_실패해도_이미_내린_사진은_REMOVED_그대로다() throws Exception {
		// given: 처리 중에 사용자가 되돌렸다
		MediaJob job = givenClaimed(WorkerFixtures.profileJob(MediaJobKind.PROCESS, 7L, 2));
		willThrow(new IllegalStateException("업로드 없음")).given(profileProcessHandler).handle(job);
		ProfileImage image = WorkerFixtures.profileImage(7L, ProfileImageStatus.REMOVED);
		given(profileImages.findUserIdById(7L)).willReturn(Optional.of(WorkerFixtures.USER_ID));
		given(profileImages.findByIdForUpdate(7L)).willReturn(Optional.of(image));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(image.getStatus()).isEqualTo(ProfileImageStatus.REMOVED);
	}

	@Test
	void DM_처리가_최종_실패하면_사진만_FAILED이고_정리_작업을_만든다() throws Exception {
		// given
		MediaJob job = givenClaimed(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 7L, 2));
		willThrow(new IllegalStateException("변환 실패")).given(dmProcessHandler).handle(job);
		com.theclimbingnight.dm.entity.DmMedia media = WorkerFixtures.dmMedia(7L,
				com.theclimbingnight.dm.entity.DmMediaStatus.PROCESSING);
		given(dmMedias.findByIdForUpdate(7L)).willReturn(Optional.of(media));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(media.getStatus()).isEqualTo(com.theclimbingnight.dm.entity.DmMediaStatus.FAILED);
		assertThat(media.isFailureNotified()).isFalse();
		verify(scheduler).onDmMediaDropped(media);
		verify(mediaRepository, never()).findById(anyLong());
		verify(profileImages, never()).findByIdForUpdate(anyLong());
	}

	@Test
	void DM_처리가_최종_실패해도_이미_REMOVED면_그대로다() throws Exception {
		// given
		MediaJob job = givenClaimed(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 7L, 2));
		willThrow(new IllegalStateException("업로드 없음")).given(dmProcessHandler).handle(job);
		com.theclimbingnight.dm.entity.DmMedia media = WorkerFixtures.dmMedia(7L,
				com.theclimbingnight.dm.entity.DmMediaStatus.REMOVED);
		given(dmMedias.findByIdForUpdate(7L)).willReturn(Optional.of(media));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(media.getStatus()).isEqualTo(com.theclimbingnight.dm.entity.DmMediaStatus.REMOVED);
		verify(scheduler, never()).onDmMediaDropped(any());
	}

	@Test
	void 처리할_수_없는_영상이면_첫_시도에_재시도_없이_FAILED이고_사진과_게시물도_FAILED다() throws Exception {
		// given
		MediaJob job = givenClaimed(MediaJobKind.PROCESS, 0);
		willThrow(new UnprocessableMediaException("지원하지 않는 코덱: vp9")).given(processHandler).handle(job);
		PostMedia media = WorkerFixtures.video(11L, PostMediaStatus.PROCESSING, "p/k11");
		Post post = WorkerFixtures.post(PostStatus.PENDING);
		given(mediaRepository.findById(11L)).willReturn(Optional.of(media));
		given(posts.findByIdForUpdate(POST_ID)).willReturn(Optional.of(post));

		// when
		processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.FAILED);
		assertThat(job.getAttempts()).isEqualTo(1);
		assertThat(job.getNextRunAt()).isEqualTo(NOW);
		assertThat(job.getLastError()).contains("지원하지 않는 코덱: vp9");
		assertThat(media.getStatus()).isEqualTo(PostMediaStatus.FAILED);
		assertThat(post.getStatus()).isEqualTo(PostStatus.FAILED);
	}

	@Test
	void VIDEO_줄은_VIDEO_작업만_가져간다() {
		// given
		given(jobs.findClaimable(NOW, MediaJobLane.VIDEO, PageRequest.of(0, 1))).willReturn(List.of());

		// when / then
		assertThat(processor.runNext(MediaJobLane.VIDEO)).isFalse();
		verify(jobs, never()).findClaimable(any(), org.mockito.ArgumentMatchers.eq(MediaJobLane.MAIN), any());
	}

	@Test
	void 종료_신호로_중단된_영상_작업은_시도_횟수_그대로_QUEUED이고_미디어_상태도_그대로다() throws Exception {
		// given: 영상 변환 중 블록된 처리기(FfmpegProcessRunner처럼 인터럽트를 감싸 던지고 표시를 다시 켠다)
		MediaJob job = givenClaimed(WorkerFixtures.job(MediaJobKind.PROCESS, MediaJobLane.VIDEO, 11L, 1));
		markRunning(job);
		PostMedia media = WorkerFixtures.video(11L, PostMediaStatus.PROCESSING, "p/k11");
		lenient().when(mediaRepository.findById(11L)).thenReturn(Optional.of(media));
		CountDownLatch entered = new CountDownLatch(1);
		willAnswer(inv -> {
			entered.countDown();
			try {
				Thread.sleep(10_000);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				throw new IllegalStateException("ffmpeg 실행 중 중단됨", e);
			}
			return null;
		}).given(processHandler).handle(job);
		// 되돌리기 기록 때 인터럽트 표시가 내려져 있어야 JDBC가 실패하지 않는다
		AtomicReference<Boolean> flagDuringRequeue = new AtomicReference<>();
		given(jobs.findById(job.getId())).willAnswer(inv -> {
			if (entered.getCount() == 0) {
				flagDuringRequeue.set(Thread.currentThread().isInterrupted());
			}
			return Optional.of(job);
		});
		AtomicReference<Boolean> result = new AtomicReference<>();
		AtomicBoolean flagAfter = new AtomicBoolean();
		Thread worker = new Thread(() -> {
			result.set(processor.runNext(MediaJobLane.VIDEO));
			flagAfter.set(Thread.currentThread().isInterrupted());
		});
		worker.start();
		assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();

		// when
		worker.interrupt();
		worker.join(5_000);

		// then
		assertThat(worker.isAlive()).isFalse();
		assertThat(result.get()).isFalse();
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isEqualTo(1);
		assertThat(job.getLockedAt()).isNull();
		assertThat(media.getStatus()).isEqualTo(PostMediaStatus.PROCESSING);
		assertThat(flagDuringRequeue.get()).isFalse();
		assertThat(flagAfter).as("루프가 멈추도록 인터럽트 표시를 되살린다").isTrue();
	}

	@Test
	void 원인_사슬에_InterruptedException이_있으면_표시가_꺼져_있어도_종료_신호로_보고_되돌린다() throws Exception {
		// given
		MediaJob job = givenClaimed(WorkerFixtures.job(MediaJobKind.PROCESS, MediaJobLane.VIDEO, 11L, 0));
		markRunning(job);
		willThrow(new IllegalStateException("중단", new InterruptedException())).given(processHandler).handle(job);

		// when
		boolean worked = processor.runNext(MediaJobLane.VIDEO);

		// then
		assertThat(worked).isFalse();
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isZero();
		assertThat(Thread.interrupted()).as("표시를 켜서 루프를 멈춘다(다음 테스트를 위해 여기서 지운다)").isTrue();
	}

	@Test
	void 가져온_뒤_불러오는_중에_종료_신호가_오면_시도_횟수_그대로_QUEUED다() throws Exception {
		// given: claim은 커밋됐고, findById 중 인터럽트(JDBC가 감싸 던짐)
		MediaJob job = givenClaimed(WorkerFixtures.job(MediaJobKind.PROCESS, MediaJobLane.VIDEO, 11L, 1));
		markRunning(job);
		AtomicReference<Boolean> flagDuringRequeue = new AtomicReference<>();
		AtomicBoolean first = new AtomicBoolean(true);
		given(jobs.findById(job.getId())).willAnswer(inv -> {
			if (first.getAndSet(false)) {
				Thread.currentThread().interrupt();
				throw new IllegalStateException("커넥션 얻기 중단", new InterruptedException());
			}
			flagDuringRequeue.set(Thread.currentThread().isInterrupted());
			return Optional.of(job);
		});

		// when
		boolean worked = processor.runNext(MediaJobLane.VIDEO);

		// then
		assertThat(worked).isFalse();
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isEqualTo(1);
		assertThat(job.getLockedAt()).isNull();
		assertThat(flagDuringRequeue.get()).isFalse();
		verify(processHandler, never()).handle(any());
		assertThat(Thread.interrupted()).as("루프가 멈추도록 표시를 되살린다").isTrue();
	}

	@Test
	void 시도_횟수_초과_기록_중에_종료_신호가_오면_FAILED로_만들지_않고_QUEUED로_되돌린다() throws Exception {
		// given: 시도 횟수를 다 쓴 작업, 실패 기록의 findById에서 인터럽트
		MediaJob job = givenClaimed(MediaJobKind.PROCESS, 3);
		markRunning(job);
		java.util.concurrent.atomic.AtomicInteger calls = new java.util.concurrent.atomic.AtomicInteger();
		given(jobs.findById(job.getId())).willAnswer(inv -> {
			if (calls.incrementAndGet() == 2) {
				Thread.currentThread().interrupt();
				throw new IllegalStateException("중단", new InterruptedException());
			}
			return Optional.of(job);
		});

		// when
		boolean worked = processor.runNext(MediaJobLane.MAIN);

		// then
		assertThat(worked).isFalse();
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isEqualTo(3);
		assertThat(Thread.interrupted()).isTrue();
	}

	@Test
	void claim_커밋_중에_종료_신호가_오면_RUNNING일_때만_되돌린다() {
		// given: claim이 커밋된 뒤 인터럽트로 예외
		MediaJob job = WorkerFixtures.job(MediaJobKind.PROCESS, MediaJobLane.VIDEO, 11L, 2);
		given(jobs.findClaimable(NOW, MediaJobLane.VIDEO, PageRequest.of(0, 1))).willReturn(List.of(job.getId()));
		given(jobs.claim(job.getId(), NOW)).willAnswer(inv -> {
			markRunning(job);
			Thread.currentThread().interrupt();
			throw new IllegalStateException("커밋 중단", new InterruptedException());
		});
		given(jobs.findById(job.getId())).willReturn(Optional.of(job));

		// when
		boolean worked = processor.runNext(MediaJobLane.VIDEO);

		// then
		assertThat(worked).isFalse();
		assertThat(job.getStatus()).isEqualTo(MediaJobStatus.QUEUED);
		assertThat(job.getAttempts()).isEqualTo(2);
		assertThat(Thread.interrupted()).isTrue();
	}

	private static void markRunning(MediaJob job) {
		org.springframework.test.util.ReflectionTestUtils.setField(job, "status", MediaJobStatus.RUNNING);
		org.springframework.test.util.ReflectionTestUtils.setField(job, "lockedAt", NOW);
	}
}
