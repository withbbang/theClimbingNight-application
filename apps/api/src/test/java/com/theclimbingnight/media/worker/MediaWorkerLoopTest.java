package com.theclimbingnight.media.worker;

import static com.theclimbingnight.media.worker.WorkerFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class MediaWorkerLoopTest {

	private final MediaJobProcessor processor = mock(MediaJobProcessor.class);
	private final MediaJobRepository jobs = mock(MediaJobRepository.class);
	private final WorkerProperties properties = new WorkerProperties(true, Duration.ofMillis(10),
			Duration.ofMillis(20), Duration.ofSeconds(30), null, null, null, Path.of("build"));
	private MediaWorkerLoop loop;

	private MediaWorkerLoop loop(MediaJobLane lane, boolean interruptOnStop) {
		loop = new MediaWorkerLoop(processor, jobs, WorkerFixtures.tx(), properties, Clock.fixed(NOW, ZoneOffset.UTC),
				lane, interruptOnStop);
		return loop;
	}

	@AfterEach
	void tearDown() {
		if (loop != null) {
			loop.stop();
		}
	}

	@Test
	void 영상_루프는_VIDEO_줄만_가져간다() {
		// when
		loop(MediaJobLane.VIDEO, true).start();

		// then
		verify(processor, timeout(2000).atLeast(2)).runNext(MediaJobLane.VIDEO);
		verify(processor, never()).runNext(MediaJobLane.MAIN);
		assertThat(loop.lane()).isEqualTo(MediaJobLane.VIDEO);
	}

	@Test
	void 멈춘_작업_되돌리기는_MAIN_루프만_15분_기준으로_한다() {
		// when
		loop(MediaJobLane.MAIN, false).start();

		// then
		verify(jobs, timeout(2000).atLeast(2)).requeueStale(NOW.minus(Duration.ofMinutes(15)));
		verify(processor, timeout(2000).atLeastOnce()).runNext(MediaJobLane.MAIN);
		loop.stop();

		MediaJobRepository videoJobs = mock(MediaJobRepository.class);
		MediaWorkerLoop video = new MediaWorkerLoop(processor, videoJobs, WorkerFixtures.tx(), properties,
				Clock.fixed(NOW, ZoneOffset.UTC), MediaJobLane.VIDEO, true);
		video.start();
		try {
			verify(processor, timeout(2000).atLeast(2)).runNext(MediaJobLane.VIDEO);
			verify(videoJobs, never()).requeueStale(any());
		} finally {
			video.stop();
		}
		assertThat(MediaWorkerLoop.STALE_AFTER).isEqualTo(Duration.ofMinutes(15));
	}

	@Test
	void 영상_루프는_멈출_때_진행_중_작업_스레드를_인터럽트한다() throws Exception {
		// given: 처리 중 블록되는 작업
		CountDownLatch entered = new CountDownLatch(1);
		AtomicBoolean interrupted = new AtomicBoolean();
		given(processor.runNext(MediaJobLane.VIDEO)).willAnswer(inv -> {
			entered.countDown();
			try {
				Thread.sleep(10_000);
			} catch (InterruptedException e) {
				interrupted.set(true);
				Thread.currentThread().interrupt();
			}
			return false;
		});
		loop(MediaJobLane.VIDEO, true).start();
		assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();

		// when
		long started = System.nanoTime();
		loop.stop();

		// then
		assertThat(interrupted).isTrue();
		assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(5));
		assertThat(loop.isRunning()).isFalse();
	}

	@Test
	void MAIN_루프는_멈출_때_인터럽트하지_않고_하던_작업을_마친다() throws Exception {
		// given
		CountDownLatch entered = new CountDownLatch(1);
		AtomicBoolean interrupted = new AtomicBoolean();
		AtomicBoolean finished = new AtomicBoolean();
		given(processor.runNext(MediaJobLane.MAIN)).willAnswer(inv -> {
			entered.countDown();
			try {
				Thread.sleep(300);
				finished.set(true);
			} catch (InterruptedException e) {
				interrupted.set(true);
			}
			return true;
		});
		loop(MediaJobLane.MAIN, false).start();
		assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();

		// when
		loop.stop();

		// then
		assertThat(interrupted).isFalse();
		assertThat(finished).isTrue();
	}

	@Test
	void 비동기_종료는_콜백으로_끝을_알리고_두_루프가_서로_기다리지_않는다() throws Exception {
		// given: MAIN은 오래 걸리는 작업 중, VIDEO는 블록된 작업 중
		CountDownLatch mainEntered = new CountDownLatch(1);
		CountDownLatch videoEntered = new CountDownLatch(1);
		CountDownLatch releaseMain = new CountDownLatch(1);
		given(processor.runNext(MediaJobLane.MAIN)).willAnswer(inv -> {
			mainEntered.countDown();
			releaseMain.await(10, TimeUnit.SECONDS);
			return true;
		});
		given(processor.runNext(MediaJobLane.VIDEO)).willAnswer(inv -> {
			videoEntered.countDown();
			try {
				Thread.sleep(10_000);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
			}
			return false;
		});
		MediaWorkerLoop main = loop(MediaJobLane.MAIN, false);
		MediaWorkerLoop video = new MediaWorkerLoop(processor, jobs, WorkerFixtures.tx(), properties,
				Clock.fixed(NOW, ZoneOffset.UTC), MediaJobLane.VIDEO, true);
		main.start();
		video.start();
		assertThat(mainEntered.await(2, TimeUnit.SECONDS)).isTrue();
		assertThat(videoEntered.await(2, TimeUnit.SECONDS)).isTrue();
		CountDownLatch mainStopped = new CountDownLatch(1);
		CountDownLatch videoStopped = new CountDownLatch(1);

		// when: Spring처럼 MAIN 먼저 stop(callback)을 부른다
		main.stop(mainStopped::countDown);
		video.stop(videoStopped::countDown);

		// then: MAIN이 끝나기 전에 VIDEO가 먼저 멈춘다
		assertThat(videoStopped.await(2, TimeUnit.SECONDS)).isTrue();
		assertThat(mainStopped.getCount()).isEqualTo(1);
		releaseMain.countDown();
		assertThat(mainStopped.await(2, TimeUnit.SECONDS)).isTrue();
	}
}
