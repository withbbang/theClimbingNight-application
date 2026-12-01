package com.theclimbingnight.media.worker;

import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.job.MediaJobStatus;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.profile.entity.ProfileImage;
import com.theclimbingnight.profile.entity.ProfileImageStatus;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 실행할 작업 하나를 가져와(조건부 UPDATE로 claim) (종류, 대상 종류)별 처리기에 넘긴다. 성공하면 DONE, 예외면 재시도
 * 정책에 따라 다시 QUEUED 또는 FAILED. {@link UnprocessableMediaException}(검사 실패)은 재시도 없이 바로 FAILED. 게시물 사진을 공개하는 작업(PROCESS·RELEASE)이 FAILED로 끝나면 사진도 FAILED로,
 * 게시물이 아직 PENDING이면 게시물도 FAILED로 둔다. 숨긴 글의 상태는 바꾸지 않는다. 프로필 사진 PROCESS가 FAILED로
 * 끝나면 사진이 아직 PROCESSING일 때만 FAILED로 둔다(그새 내려진 사진은 REMOVED 그대로). DM 사진 PROCESS도 같다.
 * 처리 중 스레드가 인터럽트되면(VIDEO 루프의 종료 신호) 실패로 세지 않고 시도 횟수 그대로 QUEUED로 되돌린다. 배포할
 * 때마다 재시도 횟수를 잃지 않게 한다. 되돌린 뒤 인터럽트 표시를 다시 켜 루프가 멈추게 한다.
 */
public class MediaJobProcessor {

	private static final Logger log = LoggerFactory.getLogger(MediaJobProcessor.class);
	private static final PageRequest ONE = PageRequest.of(0, 1);

	private final MediaJobRepository jobs;
	private final Map<HandlerKey, JobHandler> handlers = new HashMap<>();
	private final RetryPolicy retryPolicy;
	private final PostRepository posts;
	private final PostMediaRepository mediaRepository;
	private final ProfileImageRepository profileImages;
	private final DmMediaRepository dmMedias;
	private final UserRepository users;
	private final MediaJobScheduler scheduler;
	private final TransactionTemplate tx;
	private final Clock clock;

	public MediaJobProcessor(MediaJobRepository jobs, List<JobHandler> handlers, RetryPolicy retryPolicy,
			PostRepository posts, PostMediaRepository mediaRepository, ProfileImageRepository profileImages,
			DmMediaRepository dmMedias, UserRepository users, MediaJobScheduler scheduler, TransactionTemplate tx, Clock clock) {
		this.jobs = jobs;
		for (JobHandler h : handlers) {
			HandlerKey key = new HandlerKey(h.kind(), h.targetType());
			if (this.handlers.putIfAbsent(key, h) != null) {
				throw new IllegalStateException("처리기 중복: " + key);
			}
		}
		this.retryPolicy = retryPolicy;
		this.posts = posts;
		this.mediaRepository = mediaRepository;
		this.profileImages = profileImages;
		this.dmMedias = dmMedias;
		this.users = users;
		this.scheduler = scheduler;
		this.tx = tx;
		this.clock = clock;
	}

	/**
	 * lane 줄에서 작업을 하나 가져가려 했으면 true(남이 먼저 가져갔어도), 할 작업이 없거나 종료 신호로 작업을 되돌렸으면
	 * false.
	 */
	public boolean runNext(MediaJobLane lane) {
		Instant now = clock.instant();
		List<Long> ids = tx.execute(s -> jobs.findClaimable(now, lane, ONE));
		if (ids == null || ids.isEmpty()) {
			return false;
		}
		long id = ids.get(0);
		Integer claimed;
		try {
			claimed = tx.execute(s -> jobs.claim(id, now));
		} catch (RuntimeException e) {
			// claim 커밋 중 종료 신호면 커밋됐는지 모른다. RUNNING이면 되돌린다(아니면 그대로).
			if (Interrupts.isInterrupt(e)) {
				requeue(id);
				return false;
			}
			throw e;
		}
		if (claimed == null || claimed == 0) {
			return true;
		}
		// 가져온 뒤의 모든 단계(불러오기·시도 횟수 초과 기록·처리기)에서 종료 신호가 오면 시도 횟수 그대로 되돌린다.
		// 놓치면 RUNNING으로 남아 15분 뒤 requeueStale이 시도 횟수를 하나 쓴다.
		try {
			return runClaimed(id);
		} catch (RuntimeException e) {
			if (Interrupts.isInterrupt(e)) {
				requeue(id);
				return false;
			}
			throw e;
		}
	}

	private boolean runClaimed(long id) {
		MediaJob job = tx.execute(s -> jobs.findById(id).orElse(null));
		if (job == null) {
			return true;
		}
		if (retryPolicy.exhausted(job.getAttempts())) {
			fail(job.getId(), "시도 횟수 초과(처리 중 중단 반복)", true);
			return true;
		}
		try {
			JobHandler handler = handlers.get(new HandlerKey(job.getKind(), job.getTargetType()));
			if (handler == null) {
				throw new IllegalStateException("처리기 없음: " + job.getKind() + "/" + job.getTargetType());
			}
			handler.handle(job);
		} catch (Exception e) {
			if (Interrupts.isInterrupt(e)) {
				requeue(id);
				return false;
			}
			if (e instanceof UnprocessableMediaException) {
				// 다시 해도 결과가 같다(지원하지 않는 코덱 등). 재시도 없이 끝낸다.
				log.warn("미디어 작업 실패(재시도 없음) id={} kind={} target={} reason={}", job.getId(), job.getKind(),
						job.getTargetId(), e.getMessage());
				fail(job.getId(), e.getClass().getSimpleName() + ": " + e.getMessage(), false);
				return true;
			}
			String error = e.getClass().getSimpleName() + ": " + e.getMessage();
			log.warn("미디어 작업 실패 id={} kind={} target={} attempts={} error={}", job.getId(), job.getKind(),
					job.getTargetId(), job.getAttempts() + 1, error);
			fail(job.getId(), error, true);
			return true;
		}
		// 처리를 마친 직후 종료 신호가 와도 DONE 기록은 남긴다(인터럽트 표시가 켜진 채면 JDBC가 실패할 수 있다).
		Interrupts.runUninterrupted(() -> tx.executeWithoutResult(s -> jobs.findById(id).ifPresent(MediaJob::markDone)));
		return true;
	}

	/**
	 * 종료 신호로 중단된 작업. 인터럽트 표시를 내린 채 RUNNING이면 시도 횟수 그대로 QUEUED로 기록하고, 표시를 다시
	 * 켠다(루프가 멈추게). 원인 사슬에만 InterruptedException이 있던 경우에도 표시를 켠다.
	 */
	private void requeue(long jobId) {
		log.info("종료 신호로 미디어 작업을 되돌림 id={}", jobId);
		try {
			Interrupts.runUninterrupted(() -> tx.executeWithoutResult(s -> jobs.findById(jobId)
					.filter(j -> j.getStatus() == MediaJobStatus.RUNNING).ifPresent(MediaJob::requeueWithoutAttempt)));
		} finally {
			Thread.currentThread().interrupt();
		}
	}

	/** retryable이 false면 재시도 정책을 보지 않고 바로 FAILED로 끝낸다. */
	private void fail(long jobId, String error, boolean retryable) {
		tx.executeWithoutResult(s -> {
			MediaJob job = jobs.findById(jobId).orElse(null);
			if (job == null) {
				return;
			}
			Optional<Instant> next = retryable ? retryPolicy.nextRunAt(job.getAttempts() + 1, clock.instant())
					: Optional.empty();
			if (next.isPresent()) {
				job.retryAt(next.get(), error);
				return;
			}
			job.markFailed(error);
			log.error("미디어 작업 최종 실패 id={} kind={} target={}", job.getId(), job.getKind(), job.getTargetId());
			if (job.getTargetType() == MediaTargetType.POST_MEDIA
					&& (job.getKind() == MediaJobKind.PROCESS || job.getKind() == MediaJobKind.RELEASE)) {
				failMedia(job.getTargetId());
			}
			if (job.getTargetType() == MediaTargetType.PROFILE_IMAGE && job.getKind() == MediaJobKind.PROCESS) {
				failProfileImage(job.getTargetId());
			}
			if (job.getTargetType() == MediaTargetType.DM_MEDIA && job.getKind() == MediaJobKind.PROCESS) {
				failDmMedia(job.getTargetId());
			}
		});
	}

	/**
	 * 사용자 행 → 사진 행 순서로 잠가 읽어(전역 잠금 순서), 그새 되돌리기·탈퇴가 바꾼 REMOVED를 덮어쓰지 않는다.
	 * 사진 엔티티를 잠그기 전에 올리지 않도록 주인 id만 먼저 읽는다.
	 */
	private void failProfileImage(long imageId) {
		profileImages.findUserIdById(imageId).ifPresent(userId -> {
			users.findByIdForUpdate(userId);
			profileImages.findByIdForUpdate(imageId).filter(i -> i.getStatus() == ProfileImageStatus.PROCESSING)
					.ifPresent(i -> {
						i.markFailed();
						// 처리 중 NAS에 둔 원본이 남지 않게, 내려진 사진처럼 공개 사본은 바로 원본은 30일 뒤 지운다.
						// 두 처리기는 사진 상태를 보지 않고 키·경로만 보므로 FAILED 행에도 안전하다.
						scheduler.onProfileImageDropped(i);
					});
		});
	}

	/**
	 * DM 사진 행만 잠가(워커는 이 행만 잠근다) 아직 PROCESSING일 때만 FAILED로 둔다. failure_notified는 false 그대로 두어
	 * 게시기가 올린 사람에게 알린다. 결과물·원본은 내린 사진처럼 정리 작업에 맡긴다.
	 */
	private void failDmMedia(long mediaId) {
		dmMedias.findByIdForUpdate(mediaId).filter(m -> m.getStatus() == DmMediaStatus.PROCESSING).ifPresent(m -> {
			m.markFailed();
			scheduler.onDmMediaDropped(m);
		});
	}

	private void failMedia(long mediaId) {
		mediaRepository.findById(mediaId).ifPresent(media -> {
			media.markFailed();
			posts.findByIdForUpdate(media.getPostId()).filter(ProcessJobHandler::isPending).ifPresent(Post::markFailed);
		});
	}

	private record HandlerKey(MediaJobKind kind, MediaTargetType targetType) {
	}
}
