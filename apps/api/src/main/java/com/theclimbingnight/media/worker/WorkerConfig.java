package com.theclimbingnight.media.worker;

import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.MediaUrls;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import com.theclimbingnight.user.repository.UserRepository;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.http.client.ClientHttpRequestFactoryBuilder;
import org.springframework.boot.http.client.HttpClientSettings;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;

/**
 * 워커 컨테이너(app.worker.enabled=true, worker 프로필)에서만 뜨는 빈. API 컨테이너에는 워커 루프와 처리기가 없다.
 */
@Configuration
@ConditionalOnProperty(prefix = "app.worker", name = "enabled", havingValue = "true")
@EnableConfigurationProperties(WorkerProperties.class)
public class WorkerConfig {

	private static final Logger log = LoggerFactory.getLogger(WorkerConfig.class);
	private static final Duration PURGE_TIMEOUT = Duration.ofSeconds(5);

	@Bean
	TransactionTemplate workerTransactionTemplate(PlatformTransactionManager transactionManager) {
		return new TransactionTemplate(transactionManager);
	}

	@Bean
	ProcessRunner processRunner() {
		return new FfmpegProcessRunner();
	}

	@Bean
	ImageTranscoder imageTranscoder(ProcessRunner runner, WorkerProperties properties) {
		return new ImageTranscoder(runner, properties.ffmpegTimeout());
	}

	/** 뜰 때 VAAPI 시험 인코딩을 한 번 해 보고, 되면 하드웨어로 인코딩한다. */
	@Bean
	VideoTranscoder videoTranscoder(ProcessRunner runner, WorkerProperties properties) {
		boolean vaapi = VaapiProbe.available(runner, properties.vaapiDevice());
		log.info("영상 인코딩: {} (VAAPI 장치 {})", vaapi ? "VAAPI 하드웨어" : "소프트웨어(libx264)",
				properties.vaapiDevice());
		return new VideoTranscoder(runner, properties.ffmpegTimeout(), vaapi, properties.vaapiDevice());
	}

	@Bean
	OriginalStore originalStore(MediaProperties media) {
		return new OriginalStore(media.originalsDir());
	}

	@Bean
	CachePurger cachePurger(WorkerProperties properties) {
		if (!properties.cachePurgeConfigured()) {
			return new NoopCachePurger();
		}
		HttpClientSettings settings = HttpClientSettings.defaults().withTimeouts(PURGE_TIMEOUT, PURGE_TIMEOUT);
		RestClient restClient = RestClient.builder()
				.requestFactory(ClientHttpRequestFactoryBuilder.detect().build(settings))
				.build();
		return new CloudflareCachePurger(restClient, properties.cloudflareZoneId(),
				properties.cloudflareCachePurgeToken());
	}

	@Bean
	RetryPolicy retryPolicy() {
		return new RetryPolicy();
	}

	@Bean
	ProcessJobHandler processJobHandler(MediaStorage storage, OriginalStore originals, ImageTranscoder transcoder,
			VideoTranscoder videoTranscoder, PostRepository posts, PostMediaRepository mediaRepository,
			TransactionTemplate workerTransactionTemplate, Clock clock, WorkerProperties properties) {
		return new ProcessJobHandler(storage, originals, transcoder, videoTranscoder, posts, mediaRepository,
				workerTransactionTemplate, clock, properties.workDir());
	}

	@Bean
	QuarantineJobHandler quarantineJobHandler(MediaStorage storage, CachePurger purger, MediaUrls urls,
			PostRepository posts, PostMediaRepository mediaRepository, TransactionTemplate workerTransactionTemplate) {
		return new QuarantineJobHandler(storage, purger, urls, posts, mediaRepository, workerTransactionTemplate);
	}

	@Bean
	ReleaseJobHandler releaseJobHandler(MediaStorage storage, CachePurger purger, MediaUrls urls,
			OriginalStore originals, ProcessJobHandler process, MediaJobScheduler scheduler, PostRepository posts,
			PostMediaRepository mediaRepository, TransactionTemplate workerTransactionTemplate, Clock clock,
			SecureRandom random) {
		return new ReleaseJobHandler(storage, purger, urls, originals, process, scheduler, posts, mediaRepository,
				workerTransactionTemplate, clock, random);
	}

	@Bean
	DeleteMediaJobHandler deleteMediaJobHandler(MediaStorage storage, CachePurger purger, MediaUrls urls,
			PostMediaRepository mediaRepository, TransactionTemplate workerTransactionTemplate) {
		return new DeleteMediaJobHandler(storage, purger, urls, mediaRepository, workerTransactionTemplate);
	}

	@Bean
	PurgeOriginalJobHandler purgeOriginalJobHandler(OriginalStore originals, PostMediaRepository mediaRepository,
			TransactionTemplate workerTransactionTemplate) {
		return new PurgeOriginalJobHandler(originals, mediaRepository, workerTransactionTemplate);
	}

	@Bean
	ProfileProcessJobHandler profileProcessJobHandler(MediaStorage storage, OriginalStore originals,
			ImageTranscoder transcoder, UserRepository users, ProfileImageRepository images,
			MediaJobScheduler scheduler, TransactionTemplate workerTransactionTemplate, Clock clock,
			WorkerProperties properties) {
		return new ProfileProcessJobHandler(storage, originals, transcoder, users, images, scheduler,
				workerTransactionTemplate, clock, properties.workDir());
	}

	@Bean
	ProfileQuarantineJobHandler profileQuarantineJobHandler(MediaStorage storage, CachePurger purger, MediaUrls urls,
			ProfileImageRepository images, TransactionTemplate workerTransactionTemplate) {
		return new ProfileQuarantineJobHandler(storage, purger, urls, images, workerTransactionTemplate);
	}

	@Bean
	ProfileDeleteMediaJobHandler profileDeleteMediaJobHandler(MediaStorage storage, CachePurger purger,
			MediaUrls urls, ProfileImageRepository images, TransactionTemplate workerTransactionTemplate) {
		return new ProfileDeleteMediaJobHandler(storage, purger, urls, images, workerTransactionTemplate);
	}

	@Bean
	ProfilePurgeOriginalJobHandler profilePurgeOriginalJobHandler(OriginalStore originals,
			ProfileImageRepository images, TransactionTemplate workerTransactionTemplate) {
		return new ProfilePurgeOriginalJobHandler(originals, images, workerTransactionTemplate);
	}

	@Bean
	DmProcessJobHandler dmProcessJobHandler(MediaStorage storage, OriginalStore originals, ImageTranscoder transcoder,
			DmMediaRepository dmMedias, TransactionTemplate workerTransactionTemplate, Clock clock,
			WorkerProperties properties) {
		return new DmProcessJobHandler(storage, originals, transcoder, dmMedias, workerTransactionTemplate, clock,
				properties.workDir());
	}

	@Bean
	DmDeleteMediaJobHandler dmDeleteMediaJobHandler(MediaStorage storage, DmMediaRepository dmMedias,
			TransactionTemplate workerTransactionTemplate) {
		return new DmDeleteMediaJobHandler(storage, dmMedias, workerTransactionTemplate);
	}

	@Bean
	DmPurgeOriginalJobHandler dmPurgeOriginalJobHandler(OriginalStore originals, DmMediaRepository dmMedias,
			TransactionTemplate workerTransactionTemplate) {
		return new DmPurgeOriginalJobHandler(originals, dmMedias, workerTransactionTemplate);
	}

	/**
	 * 두 루프가 함께 쓰는 처리기. 만들 때(루프가 돌기 전) 작업 폴더를 (없으면) 만들고 남은 {@code media-*} 찌꺼기를 지운다. 루프는
	 * 모든 빈이 만들어진 뒤에 시작하므로 지우는 동안 쓰는 폴더가 없다.
	 */
	@Bean
	MediaJobProcessor mediaJobProcessor(MediaJobRepository jobs, List<JobHandler> handlers, RetryPolicy retryPolicy,
			PostRepository posts, PostMediaRepository mediaRepository, ProfileImageRepository profileImages,
			DmMediaRepository dmMedias, UserRepository users, MediaJobScheduler scheduler, TransactionTemplate workerTransactionTemplate,
			Clock clock, WorkerProperties properties) {
		WorkDirCleaner.prepare(properties.workDir());
		return new MediaJobProcessor(jobs, handlers, retryPolicy, posts, mediaRepository, profileImages, dmMedias,
				users, scheduler, workerTransactionTemplate, clock);
	}

	/** 영상 변환을 뺀 모든 작업. 멈출 때 하던 작업(수 초)을 마친다. 두 줄의 멈춘 작업 되돌리기도 이 루프만 한다. */
	@Bean
	MediaWorkerLoop mediaWorkerLoop(MediaJobProcessor processor, MediaJobRepository jobs,
			TransactionTemplate workerTransactionTemplate, WorkerProperties properties, Clock clock) {
		return new MediaWorkerLoop(processor, jobs, workerTransactionTemplate, properties, clock, MediaJobLane.MAIN,
				false);
	}

	/** 영상 변환(VIDEO 줄). 멈출 때 스레드를 인터럽트해 ffmpeg를 끊고 작업을 시도 횟수 그대로 되돌린다. */
	@Bean
	MediaWorkerLoop mediaVideoWorkerLoop(MediaJobProcessor processor, MediaJobRepository jobs,
			TransactionTemplate workerTransactionTemplate, WorkerProperties properties, Clock clock) {
		return new MediaWorkerLoop(processor, jobs, workerTransactionTemplate, properties, clock, MediaJobLane.VIDEO,
				true);
	}
}
