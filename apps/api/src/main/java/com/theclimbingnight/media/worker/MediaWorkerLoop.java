package com.theclimbingnight.media.worker;

import com.theclimbingnight.common.FailureSummary;
import com.theclimbingnight.media.job.MediaJobLane;
import com.theclimbingnight.media.job.MediaJobRepository;
import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 워커 컨테이너의 작업 루프 하나. {@code @Scheduled}가 아니라 줄(lane)마다 스레드 하나로 돈다(줄 안 동시성 1).
 * MAIN 루프({@code media-worker})는 매번 {@link #STALE_AFTER} 넘게 RUNNING인 작업을 되돌리고 작업 하나를 처리한다.
 * VIDEO 루프({@code media-worker-video})는 영상 변환만 하고 되돌리기는 하지 않는다(MAIN이 두 줄 모두 되돌린다).
 * 작업이 있으면 쉬지 않고 다음 작업을, 없으면 pollInterval부터 idleMaxInterval까지 두 배씩 늘려 쉰다.
 * <p>
 * 종료 신호를 받으면 새 작업을 가져가지 않는다. interruptOnStop이 false(MAIN)면 지금 작업을 마치고, true(VIDEO)면 스레드를
 * 인터럽트해 ffmpeg를 끊고 작업을 시도 횟수 그대로 QUEUED로 되돌린 뒤 멈춘다. 어느 쪽이든 최대 {@link #STOP_TIMEOUT}
 * 기다린다. Spring은 {@link #stop(Runnable)}을 부르고 콜백을 기다리므로(timeout-per-shutdown-phase) 두 루프가 서로를
 * 기다리지 않고 함께 멈추며, 다음 종료 단계(DB 풀 닫기 등)는 두 루프가 멈춘 뒤에 간다.
 * 데몬이 아닌 스레드라 웹 서버가 없는 워커 프로세스가 이 스레드로 살아 있다.
 */
public class MediaWorkerLoop implements SmartLifecycle {

	private static final Logger log = LoggerFactory.getLogger(MediaWorkerLoop.class);
	/** 영상 작업 하나의 최악(다운로드 + 인코딩 7분 + 포스터 + 업로드)이 10분에 가까워 그보다 넉넉히 둔다. */
	static final Duration STALE_AFTER = Duration.ofMinutes(15);
	/**
	 * VIDEO 루프는 인터럽트로 ffmpeg를 바로 끊지만, 인터럽트가 듣지 않는 R2 다운로드(최대 150MB)·업로드 중이면 그 호출이
	 * 끝나야 멈추고, 그 뒤 작업을 QUEUED로 되돌리는 기록을 한다. 그만큼 기다려야 RUNNING에 묶이지 않는다(묶이면
	 * {@link #STALE_AFTER} 뒤 시도 횟수를 하나 쓰고 되돌려진다). MAIN의 사진 작업(ffmpeg 최대 2번, 각 30초 + 업로드)도 이 안에
	 * 끝난다. worker 프로필의 spring.lifecycle.timeout-per-shutdown-phase(85초)보다 짧고, compose stop_grace_period(90초)보다
	 * 짧다.
	 */
	static final Duration STOP_TIMEOUT = Duration.ofSeconds(80);

	private final MediaJobProcessor processor;
	private final MediaJobRepository jobs;
	private final TransactionTemplate tx;
	private final WorkerProperties properties;
	private final Clock clock;
	private final MediaJobLane lane;
	private final boolean interruptOnStop;
	private final Object monitor = new Object();
	private volatile boolean running;
	private volatile Thread thread;

	public MediaWorkerLoop(MediaJobProcessor processor, MediaJobRepository jobs, TransactionTemplate tx,
			WorkerProperties properties, Clock clock, MediaJobLane lane, boolean interruptOnStop) {
		this.processor = processor;
		this.jobs = jobs;
		this.tx = tx;
		this.properties = properties;
		this.clock = clock;
		this.lane = lane;
		this.interruptOnStop = interruptOnStop;
	}

	public MediaJobLane lane() {
		return lane;
	}

	public boolean interruptOnStop() {
		return interruptOnStop;
	}

	private String threadName() {
		return lane == MediaJobLane.MAIN ? "media-worker" : "media-worker-video";
	}

	@Override
	public void start() {
		running = true;
		Thread t = new Thread(this::loop, threadName());
		t.setDaemon(false);
		thread = t;
		t.start();
		log.info("미디어 워커 시작 lane={} {}", lane, properties);
	}

	@Override
	public void stop() {
		signalStop();
		awaitStop();
	}

	/** 멈춤 신호만 보내고 기다림은 따로 해, 같은 종료 단계의 다른 루프가 이 루프를 기다리지 않게 한다. */
	@Override
	public void stop(Runnable callback) {
		signalStop();
		Thread waiter = new Thread(() -> {
			try {
				awaitStop();
			} finally {
				callback.run();
			}
		}, threadName() + "-stop");
		waiter.setDaemon(true);
		waiter.start();
	}

	private void signalStop() {
		synchronized (monitor) {
			running = false;
			monitor.notifyAll();
		}
		Thread t = thread;
		if (interruptOnStop && t != null) {
			t.interrupt();
		}
	}

	private void awaitStop() {
		Thread t = thread;
		if (t == null) {
			return;
		}
		try {
			t.join(STOP_TIMEOUT.toMillis());
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
		if (t.isAlive()) {
			log.warn("미디어 워커(lane={})가 {}초 안에 멈추지 않았습니다. 진행 중 작업은 {}분 뒤 다시 QUEUED가 됩니다.", lane,
					STOP_TIMEOUT.toSeconds(), STALE_AFTER.toMinutes());
		}
	}

	@Override
	public boolean isRunning() {
		return running;
	}

	private void loop() {
		Duration delay = properties.pollInterval();
		while (running) {
			boolean worked = false;
			try {
				if (lane == MediaJobLane.MAIN) {
					tx.executeWithoutResult(s -> jobs.requeueStale(clock.instant().minus(STALE_AFTER)));
				}
				worked = processor.runNext(lane);
			} catch (RuntimeException e) {
				if (running) {
					log.warn("미디어 워커 반복 실패 lane={} {}", lane, FailureSummary.of(e));
				}
			}
			if (worked) {
				delay = properties.pollInterval();
				continue;
			}
			pause(delay);
			delay = min(delay.multipliedBy(2), properties.idleMaxInterval());
		}
		log.info("미디어 워커 멈춤 lane={}", lane);
	}

	private void pause(Duration delay) {
		synchronized (monitor) {
			if (!running) {
				return;
			}
			try {
				monitor.wait(delay.toMillis());
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				// signalStop은 running=false를 먼저 쓰고 인터럽트한다. 정상 종료에서도 notify보다 인터럽트가 먼저 잡힐 수
				// 있으니, 인터럽트 시점에 running이 아직 true였을 때만 종료 신호 없는 예상 밖 중단으로 본다.
				boolean wasRunning = running;
				running = false;
				if (wasRunning) {
					log.warn("미디어 워커(lane={})가 종료 신호 없이 인터럽트되어 멈춥니다.", lane);
				}
			}
		}
	}

	private static Duration min(Duration a, Duration b) {
		return a.compareTo(b) <= 0 ? a : b;
	}
}
