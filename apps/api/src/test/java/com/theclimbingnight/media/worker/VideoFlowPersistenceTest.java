package com.theclimbingnight.media.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.feed.dto.PostCreateRequest;
import com.theclimbingnight.feed.dto.PostDraftResponse;
import com.theclimbingnight.feed.dto.PostMediaSpec;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostMediaStatus;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.feed.repository.PostLikeRepository;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.feed.service.PostCommandService;
import com.theclimbingnight.feed.service.PostResponseMapper;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.MediaUrls;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.job.MediaJobStatus;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.media.storage.PresignedUpload;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 영상 작업 흐름(두 줄 동시 처리, 처리 중 숨김, 삭제, 복원, 하루 상한)이 실제 트랜잭션에서 맞게 저장되는지 본다.
 * R2와 ffmpeg만 가짜(메모리 저장소, 파일만 만드는 변환기)고 처리기·{@link MediaJobProcessor}·{@link MediaJobScheduler}·
 * 저장소는 진짜다. 테스트 트랜잭션 없이 커밋하고 새로 읽은 값으로 확인한다. 만든 행은 끝나면 지운다.
 */
@DataJpaTest
@Import({com.theclimbingnight.common.config.ClockConfig.class,
		com.theclimbingnight.common.config.JpaAuditingConfig.class, MediaJobScheduler.class})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class VideoFlowPersistenceTest {

	private static final long WAIT_SECONDS = 10;

	@TempDir Path workDir;
	@TempDir Path originalsDir;

	@Autowired UserRepository users;
	@Autowired PostRepository posts;
	@Autowired PostMediaRepository mediaRepository;
	@Autowired PostLikeRepository likes;
	@Autowired ProfileImageRepository profileImages;
	@Autowired com.theclimbingnight.dm.repository.DmMediaRepository dmMedias;
	@Autowired MediaJobRepository jobs;
	@Autowired MediaJobScheduler scheduler;
	@Autowired PlatformTransactionManager transactionManager;
	@Autowired Clock clock;

	private TransactionTemplate tx;
	private FakeStorage storage;
	private OriginalStore originals;
	private FakeVideoTranscoder videoTranscoder;
	private ImageTranscoder imageTranscoder;
	private volatile Hook imageHook = () -> {
	};
	private MediaUrls urls;
	private MediaJobProcessor processor;
	private final List<Long> userIds = new ArrayList<>();

	@BeforeEach
	void setUp() throws IOException {
		tx = new TransactionTemplate(transactionManager);
		storage = new FakeStorage();
		originals = new OriginalStore(originalsDir);
		videoTranscoder = new FakeVideoTranscoder();
		imageTranscoder = mock(ImageTranscoder.class);
		given(imageTranscoder.transcode(any(), any())).willAnswer(inv -> {
			imageHook.run();
			return WorkerFixtures.transcoded(inv.getArgument(1, Path.class));
		});
		urls = new MediaUrls(new MediaProperties(true, "a", "k", "s", "in", "pub", "https://m.example", null));
		CachePurger purger = new NoopCachePurger();
		ProcessJobHandler process = new ProcessJobHandler(storage, originals, imageTranscoder, videoTranscoder, posts,
				mediaRepository, tx, clock, workDir);
		List<JobHandler> handlers = List.of(process,
				new QuarantineJobHandler(storage, purger, urls, posts, mediaRepository, tx),
				new ReleaseJobHandler(storage, purger, urls, originals, process, scheduler, posts, mediaRepository, tx,
						clock, new SecureRandom()),
				new DeleteMediaJobHandler(storage, purger, urls, mediaRepository, tx),
				new PurgeOriginalJobHandler(originals, mediaRepository, tx));
		processor = new MediaJobProcessor(jobs, handlers, new RetryPolicy(), posts, mediaRepository, profileImages,
				dmMedias, users, scheduler, tx, clock);
		// 다른 테스트가 남긴 작업을 이 테스트의 runNext가 가져가지 않게, 시작할 때 줄이 비어 있어야 한다.
		assertThat(claimable(MediaJobLane.MAIN)).as("MAIN 줄에 남은 작업").isEmpty();
		assertThat(claimable(MediaJobLane.VIDEO)).as("VIDEO 줄에 남은 작업").isEmpty();
	}

	@AfterEach
	void cleanUp() {
		videoTranscoder.hook = () -> {
		};
		tx.executeWithoutResult(s -> {
			for (long userId : userIds) {
				List<Post> owned = posts.findAll().stream().filter(p -> p.getAuthorId() == userId).toList();
				List<Long> postIds = owned.stream().map(Post::getId).toList();
				List<PostMedia> media = mediaRepository.findAllByPostIdInOrderBySortOrder(postIds);
				List<Long> mediaIds = media.stream().map(PostMedia::getId).toList();
				jobs.deleteAll(jobs.findAll().stream()
						.filter(j -> j.getTargetType() == MediaTargetType.POST_MEDIA
								&& mediaIds.contains(j.getTargetId()))
						.toList());
				mediaRepository.deleteAll(media);
				posts.deleteAll(owned);
				users.deleteById(userId);
			}
		});
	}

	@Test
	void photoAndVideoLanesPublishOnce() throws Exception {
		// given: 사진 1 + 영상 1인 PENDING 글. 두 변환기는 서로를 기다려 두 처리가 확실히 겹치게 한다.
		long author = user("두줄동시");
		long postId = post(author, PostStatus.PENDING);
		PostMedia photo = media(postId, 0, false, PostMediaStatus.PROCESSING);
		PostMedia video = media(postId, 1, true, PostMediaStatus.PROCESSING);
		storage.upload(photo.getUploadKey());
		storage.upload(video.getUploadKey());
		tx.executeWithoutResult(s -> scheduler.enqueueProcess(List.of(photo, video)));
		CyclicBarrier bothTranscoding = new CyclicBarrier(2);
		Hook meet = () -> bothTranscoding.await(WAIT_SECONDS, TimeUnit.SECONDS);
		imageHook = meet;
		videoTranscoder.hook = meet;
		Instant before = clock.instant();

		// when: 두 줄을 두 스레드에서 동시에
		CountDownLatch start = new CountDownLatch(1);
		ExecutorService pool = Executors.newFixedThreadPool(2);
		try {
			Future<Boolean> videoLane = pool.submit(() -> {
				start.await();
				return processor.runNext(MediaJobLane.VIDEO);
			});
			Future<Boolean> mainLane = pool.submit(() -> {
				start.await();
				return processor.runNext(MediaJobLane.MAIN);
			});
			start.countDown();
			assertThat(videoLane.get(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
			assertThat(mainLane.get(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		} finally {
			pool.shutdownNow();
		}

		// then: 새로 읽은 값. 글은 한 번 보이게 되고 두 미디어 모두 READY
		Post post = posts.findById(postId).orElseThrow();
		assertThat(post.getStatus()).isEqualTo(PostStatus.VISIBLE);
		assertThat(post.getPublishedAt()).isNotNull().isBetween(before, clock.instant());
		assertThat(statusOf(photo.getId())).isEqualTo(PostMediaStatus.READY);
		assertThat(statusOf(video.getId())).isEqualTo(PostMediaStatus.READY);
		assertThat(jobsOf(photo.getId(), video.getId())).extracting(MediaJob::getStatus)
				.containsExactly(MediaJobStatus.DONE, MediaJobStatus.DONE);
		assertThat(storage.publicKeys()).containsAll(fresh(photo.getId()).publicKeys())
				.containsAll(fresh(video.getId()).publicKeys());
		assertThat(mediaRepository.findById(video.getId()).orElseThrow().getDurationMs()).isEqualTo(12345);
		assertThat(leftoverWorkDirs()).isEmpty();
	}

	@Test
	void hideDuringVideoProcessingLeavesNoPublicCopy() throws Exception {
		// given: 영상 PENDING 글. 변환기는 들어온 걸 알리고 풀어 줄 때까지 멈춘다.
		long author = user("처리중숨김");
		long postId = post(author, PostStatus.PENDING);
		PostMedia video = media(postId, 0, true, PostMediaStatus.PROCESSING);
		storage.upload(video.getUploadKey());
		tx.executeWithoutResult(s -> scheduler.enqueueProcess(List.of(video)));
		MediaJob processJob = jobsOf(video.getId()).get(0);
		CountDownLatch entered = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		videoTranscoder.hook = () -> {
			entered.countDown();
			assertThat(release.await(WAIT_SECONDS, TimeUnit.SECONDS)).as("변환 풀어 주기").isTrue();
		};

		ExecutorService pool = Executors.newSingleThreadExecutor();
		try {
			Future<Boolean> videoLane = pool.submit(() -> processor.runNext(MediaJobLane.VIDEO));
			assertThat(entered.await(WAIT_SECONDS, TimeUnit.SECONDS)).as("변환 시작").isTrue();

			// when: 변환 도중 숨김을 커밋하고 MAIN 줄을 돌린다
			tx.executeWithoutResult(s -> {
				Post post = posts.findByIdForUpdate(postId).orElseThrow();
				post.hide(false);
				scheduler.onPostHidden(post);
			});
			boolean ranMain = processor.runNext(MediaJobLane.MAIN);

			// then: 영상 작업이 RUNNING인 채로 격리 작업이 끝났다
			assertThat(ranMain).isTrue();
			assertThat(jobs.findById(processJob.getId()).orElseThrow().getStatus()).isEqualTo(MediaJobStatus.RUNNING);
			assertThat(jobsOf(video.getId())).filteredOn(j -> j.getKind() == MediaJobKind.QUARANTINE)
					.extracting(MediaJob::getStatus).containsExactly(MediaJobStatus.DONE);

			// when: 변환을 풀어 준다
			release.countDown();
			assertThat(videoLane.get(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
		} finally {
			release.countDown();
			pool.shutdownNow();
		}

		// then: 공개 버킷에 그 미디어의 키가 하나도 없고, 올린 적도 없다
		PostMedia after = fresh(video.getId());
		assertThat(storage.publicKeys()).doesNotContainAnyElementsOf(after.publicKeys());
		assertThat(storage.everPutPublic()).noneMatch(k -> k.startsWith(after.getPublicKey()));
		assertThat(posts.findById(postId).orElseThrow().getStatus()).isEqualTo(PostStatus.HIDDEN);
		assertThat(after.getStatus()).isEqualTo(PostMediaStatus.PROCESSING);
		assertThat(after.getOriginalPath()).isNotNull();
		assertThat(jobs.findById(processJob.getId()).orElseThrow().getStatus()).isEqualTo(MediaJobStatus.DONE);
		assertThat(leftoverWorkDirs()).isEmpty();
	}

	@Test
	void videoPostRemovalSchedulesCleanup() {
		// given: 공개된 영상 글. 공개 버킷에 v.mp4·d.webp·t.webp가 있다.
		long author = user("영상삭제");
		long postId = post(author, PostStatus.VISIBLE);
		PostMedia video = media(postId, 0, true, PostMediaStatus.READY);
		video.publicKeys().forEach(storage::putPublicKey);
		storage.upload(video.getUploadKey());
		PostCommandService service = postService();
		Instant before = clock.instant();

		// when
		tx.executeWithoutResult(s -> service.delete(author, Role.MEMBER, postId));
		Instant after = clock.instant();

		// then: DELETE_MEDIA(MAIN)와 30일 뒤 PURGE_ORIGINAL
		List<MediaJob> created = jobsOf(video.getId());
		assertThat(created).extracting(MediaJob::getKind)
				.containsExactlyInAnyOrder(MediaJobKind.DELETE_MEDIA, MediaJobKind.PURGE_ORIGINAL);
		MediaJob delete = kind(created, MediaJobKind.DELETE_MEDIA);
		MediaJob purge = kind(created, MediaJobKind.PURGE_ORIGINAL);
		assertThat(delete.getLane()).isEqualTo(MediaJobLane.MAIN);
		assertThat(purge.getNextRunAt()).isBetween(before.plus(Duration.ofDays(30)).minusSeconds(1),
				after.plus(Duration.ofDays(30)).plusSeconds(1));

		// when: MAIN 줄을 한 번 돌린다
		assertThat(processor.runNext(MediaJobLane.MAIN)).isTrue();

		// then: 공개 키 셋과 업로드가 지워졌고, 원본 정리는 30일 뒤를 기다린다
		assertThat(storage.publicKeys()).doesNotContain(video.getPublicKey() + "/v.mp4",
				video.getPublicKey() + "/d.webp", video.getPublicKey() + "/t.webp");
		assertThat(storage.hasUpload(video.getUploadKey())).isFalse();
		assertThat(jobs.findById(delete.getId()).orElseThrow().getStatus()).isEqualTo(MediaJobStatus.DONE);
		assertThat(jobs.findById(purge.getId()).orElseThrow().getStatus()).isEqualTo(MediaJobStatus.QUEUED);
	}

	@Test
	void restoreVideoUsesQuarantineOnMainOrRequeuesVideo() throws IOException {
		// given: 숨긴 영상 글 둘. 하나는 격리본 셋이 있고, 하나는 격리본 없이 NAS 원본만 있다.
		long author = user("영상복원");
		long quarantinedPost = post(author, PostStatus.HIDDEN);
		PostMedia quarantined = media(quarantinedPost, 0, true, PostMediaStatus.READY);
		quarantined.publicKeys().forEach(storage::putQuarantineKey);
		long originalPost = post(author, PostStatus.HIDDEN);
		PostMedia fromOriginal = media(originalPost, 0, true, PostMediaStatus.READY);
		String originalPath;
		try (InputStream in = new ByteArrayInputStream(new byte[100])) {
			originalPath = originals.save(fromOriginal.getId(), "mp4", in, clock.instant());
		}
		tx.executeWithoutResult(s -> mediaRepository.findById(fromOriginal.getId()).orElseThrow()
				.markReady(originalPath, 720, 1280, 5000, 12345));

		// when: 격리본이 있는 글을 복원하고 MAIN을 한 번 돌린다
		restore(quarantinedPost);
		assertThat(processor.runNext(MediaJobLane.MAIN)).isTrue();

		// then: MAIN 한 번에 새 키로 보이고, VIDEO 줄에는 아무것도 없다
		PostMedia restored = fresh(quarantined.getId());
		assertThat(posts.findById(quarantinedPost).orElseThrow().getStatus()).isEqualTo(PostStatus.VISIBLE);
		assertThat(restored.getStatus()).isEqualTo(PostMediaStatus.READY);
		assertThat(restored.getPublicKey()).isNotEqualTo(quarantined.getPublicKey());
		assertThat(storage.publicKeys()).containsAll(restored.publicKeys());
		assertThat(storage.quarantineKeys()).doesNotContainAnyElementsOf(quarantined.publicKeys());
		assertThat(jobsOf(quarantined.getId())).extracting(MediaJob::getLane).containsOnly(MediaJobLane.MAIN);
		assertThat(claimable(MediaJobLane.VIDEO)).isEmpty();

		// when: 격리본이 없는 글을 복원하고 MAIN을 한 번 돌린다
		restore(originalPost);
		assertThat(processor.runNext(MediaJobLane.MAIN)).isTrue();

		// then: 글은 아직 PENDING, VIDEO 줄에 RELEASE가 하나 생겼다
		assertThat(posts.findById(originalPost).orElseThrow().getStatus()).isEqualTo(PostStatus.PENDING);
		assertThat(jobsOf(fromOriginal.getId()))
				.filteredOn(j -> j.getKind() == MediaJobKind.RELEASE && j.getLane() == MediaJobLane.VIDEO)
				.extracting(MediaJob::getStatus).containsExactly(MediaJobStatus.QUEUED);

		// when: VIDEO 줄을 돌린다
		assertThat(processor.runNext(MediaJobLane.VIDEO)).isTrue();

		// then: 원본으로 다시 변환해 새 키로 보인다
		PostMedia reprocessed = fresh(fromOriginal.getId());
		assertThat(posts.findById(originalPost).orElseThrow().getStatus()).isEqualTo(PostStatus.VISIBLE);
		assertThat(reprocessed.getStatus()).isEqualTo(PostMediaStatus.READY);
		assertThat(reprocessed.getPublicKey()).isNotEqualTo(fromOriginal.getPublicKey());
		assertThat(storage.publicKeys()).containsAll(reprocessed.publicKeys())
				.doesNotContainAnyElementsOf(fromOriginal.publicKeys());
		assertThat(jobsOf(fromOriginal.getId())).extracting(MediaJob::getStatus).containsOnly(MediaJobStatus.DONE);
		assertThat(leftoverWorkDirs()).isEmpty();
	}

	@Test
	void dailyLimitCountsPublishedNotDrafts() {
		// given: 오늘 초안 영상 3개(세지 않음)와 게시한 영상 7개
		long author = user("하루상한");
		long draft = post(author, PostStatus.DRAFT);
		for (int i = 0; i < 3; i++) {
			media(draft, i, true, PostMediaStatus.UPLOADING);
		}
		long visible = post(author, PostStatus.VISIBLE);
		for (int i = 0; i < 4; i++) {
			media(visible, i, true, PostMediaStatus.READY);
		}
		long pending = post(author, PostStatus.PENDING);
		for (int i = 0; i < 3; i++) {
			media(pending, i, true, PostMediaStatus.PROCESSING);
		}
		PostCommandService service = postService();
		PostCreateRequest threeVideos = new PostCreateRequest(List.of(videoSpec(), videoSpec(), videoSpec()));

		// when: 7 + 3 = 10
		PostDraftResponse ok = tx.execute(s -> service.createDraft(author, threeVideos));

		// then: 만들어진다
		assertThat(ok).isNotNull();
		assertThat(posts.findById(ok.postId()).orElseThrow().getStatus()).isEqualTo(PostStatus.DRAFT);
		assertThat(mediaRepository.findAllByPostIdOrderBySortOrder(ok.postId())).hasSize(3);

		// when: 게시한 영상이 8개가 되면 8 + 3 = 11
		long another = post(author, PostStatus.VISIBLE);
		media(another, 0, true, PostMediaStatus.READY);

		// then: 초안 만들기와 게시 확정 모두 429
		assertThatThrownBy(() -> tx.executeWithoutResult(s -> service.createDraft(author, threeVideos)))
				.isInstanceOfSatisfying(BusinessException.class, e -> {
					assertThat(e.getErrorCode()).isEqualTo(ErrorCode.POST_VIDEO_DAILY_LIMIT);
					assertThat(e.getErrorCode().getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
				});
		assertThatThrownBy(() -> tx.executeWithoutResult(s -> service.publish(author, ok.postId(), "본문")))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.POST_VIDEO_DAILY_LIMIT));
		assertThat(posts.findAll().stream().filter(p -> p.getAuthorId() == author)).hasSize(5);
		assertThat(posts.findById(ok.postId()).orElseThrow().getStatus()).isEqualTo(PostStatus.DRAFT);
	}

	// --- 준비 ---

	private long user(String nickname) {
		User user = tx.execute(s -> users.save(User.create(nickname)));
		userIds.add(user.getId());
		return user.getId();
	}

	private long post(long authorId, PostStatus status) {
		return tx.execute(s -> {
			Post post = Post.draft(authorId);
			if (status != PostStatus.DRAFT) {
				post.publish("본문", java.time.Instant.now());
			}
			if (status == PostStatus.VISIBLE || status == PostStatus.HIDDEN) {
				post.markVisible(clock.instant());
			}
			if (status == PostStatus.HIDDEN) {
				post.hide(false);
			}
			return posts.save(post).getId();
		});
	}

	private PostMedia media(long postId, int order, boolean video, PostMediaStatus status) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		return tx.execute(s -> {
			PostMedia m = video ? PostMedia.video(postId, order, "uploads/" + hex + ".mp4", "p/" + hex)
					: PostMedia.image(postId, order, "uploads/" + hex + ".jpg", "p/" + hex);
			if (video) {
				m.declare(720, 1280, 5000, 12345);
			} else {
				m.declare(1080, 810, 1234, null);
			}
			if (status == PostMediaStatus.PROCESSING) {
				m.markProcessing();
			} else if (status == PostMediaStatus.READY) {
				m.markReady(null, 720, 1280, 5000, video ? 12345 : null);
			}
			return mediaRepository.save(m);
		});
	}

	private void restore(long postId) {
		tx.executeWithoutResult(s -> {
			Post post = posts.findByIdForUpdate(postId).orElseThrow();
			post.restore();
			scheduler.onPostRestored(post);
		});
	}

	private PostCommandService postService() {
		return new PostCommandService(posts, mediaRepository, users, storage, scheduler, new PostResponseMapper(urls),
				likes, new UserAvatars(profileImages, urls), new SecureRandom(), clock);
	}

	private static PostMediaSpec videoSpec() {
		return new PostMediaSpec(PostMediaSpec.VIDEO_TYPE, 5000, 720, 1280, 12345);
	}

	// --- 새로 읽기 ---

	private PostMedia fresh(long mediaId) {
		return mediaRepository.findById(mediaId).orElseThrow();
	}

	private PostMediaStatus statusOf(long mediaId) {
		return fresh(mediaId).getStatus();
	}

	private List<MediaJob> jobsOf(Long... mediaIds) {
		List<Long> ids = List.of(mediaIds);
		return jobs.findAll().stream()
				.filter(j -> j.getTargetType() == MediaTargetType.POST_MEDIA && ids.contains(j.getTargetId()))
				.sorted(java.util.Comparator.comparing(MediaJob::getId))
				.toList();
	}

	private static MediaJob kind(List<MediaJob> list, MediaJobKind kind) {
		return list.stream().filter(j -> j.getKind() == kind).findFirst().orElseThrow();
	}

	private List<Long> claimable(MediaJobLane lane) {
		return jobs.findClaimable(clock.instant(), lane, org.springframework.data.domain.PageRequest.of(0, 10));
	}

	private List<Path> leftoverWorkDirs() throws IOException {
		try (Stream<Path> files = Files.list(workDir)) {
			return files.filter(p -> p.getFileName().toString().startsWith(WorkDirCleaner.PREFIX)).toList();
		}
	}

	// --- 가짜 ---

	@FunctionalInterface
	interface Hook {
		void run() throws Exception;
	}

	/** ffmpeg 없이 작업 폴더에 결과 파일만 만든다. hook으로 변환 도중 멈추게 할 수 있다. */
	static final class FakeVideoTranscoder extends VideoTranscoder {

		volatile Hook hook = () -> {
		};

		FakeVideoTranscoder() {
			super((command, timeout) -> {
				throw new AssertionError("ffmpeg를 실행하면 안 된다: " + command);
			}, Duration.ofSeconds(30), false);
		}

		@Override
		public TranscodedVideo transcode(Path source, Path workDir) throws IOException {
			try {
				hook.run();
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				throw new InterruptedIOException("변환 중단");
			} catch (IOException | RuntimeException | Error e) {
				throw e;
			} catch (Exception e) {
				throw new IllegalStateException(e);
			}
			return WorkerFixtures.transcodedVideo(workDir);
		}
	}

	/** 메모리 R2. 비공개(업로드·격리)와 공개 버킷의 키만 기억한다. */
	static final class FakeStorage implements MediaStorage {

		private final Map<String, Long> uploads = new ConcurrentHashMap<>();
		private final Set<String> publicBucket = ConcurrentHashMap.newKeySet();
		private final Set<String> everPut = ConcurrentHashMap.newKeySet();
		private final Set<String> quarantine = ConcurrentHashMap.newKeySet();

		void upload(String key) {
			uploads.put(key, 5000L);
		}

		boolean hasUpload(String key) {
			return uploads.containsKey(key);
		}

		void putPublicKey(String key) {
			publicBucket.add(key);
		}

		void putQuarantineKey(String key) {
			quarantine.add(key);
		}

		Set<String> publicKeys() {
			return Set.copyOf(publicBucket);
		}

		Set<String> everPutPublic() {
			return Set.copyOf(everPut);
		}

		Set<String> quarantineKeys() {
			return Set.copyOf(quarantine);
		}

		@Override
		public PresignedUpload presignUpload(String key, String contentType, long byteSize, Duration ttl) {
			return new PresignedUpload("https://upload.example/" + key, Map.of(), Instant.now().plus(ttl));
		}

		@Override
		public OptionalLong uploadedSize(String key) {
			Long size = uploads.get(key);
			return size == null ? OptionalLong.empty() : OptionalLong.of(size);
		}

		@Override
		public InputStream openUpload(String key) {
			if (!uploads.containsKey(key)) {
				throw new IllegalStateException("업로드 없음: " + key);
			}
			return new ByteArrayInputStream(new byte[100]);
		}

		@Override
		public void deleteUpload(String key) {
			uploads.remove(key);
		}

		@Override
		public void putPublic(String key, Path file, String contentType) {
			if (!Files.isRegularFile(file)) {
				throw new IllegalStateException("올릴 파일 없음: " + file);
			}
			everPut.add(key);
			publicBucket.add(key);
		}

		@Override
		public void deletePublic(String key) {
			publicBucket.remove(key);
		}

		@Override
		public void copyPublicToQuarantine(String publicKey) {
			if (!publicBucket.contains(publicKey)) {
				throw new IllegalStateException("공개본 없음: " + publicKey);
			}
			quarantine.add(publicKey);
		}

		@Override
		public void copyQuarantineToPublic(String quarantineKey, String newPublicKey) {
			if (!quarantine.contains(quarantineKey)) {
				throw new IllegalStateException("격리본 없음: " + quarantineKey);
			}
			everPut.add(newPublicKey);
			publicBucket.add(newPublicKey);
		}

		@Override
		public void deleteQuarantine(String publicKey) {
			quarantine.remove(publicKey);
		}

		@Override
		public boolean publicExists(String key) {
			return publicBucket.contains(key);
		}

		@Override
		public boolean quarantineExists(String publicKey) {
			return quarantine.contains(publicKey);
		}

		@Override
		public URI presignQuarantineGet(String publicKey, Duration ttl) {
			return URI.create("https://quarantine.example/" + publicKey);
		}

		@Override
		public void putPrivate(String key, Path file, String contentType) {
		}

		@Override
		public void deletePrivate(String key) {
		}

		@Override
		public URI presignPrivateGet(String key, Duration ttl) {
			return URI.create("https://private.example/" + key);
		}
	}
}
