package com.theclimbingnight.dm.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.willThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;

class DmEventListenerTest {

	private final DmEventPublisher publisher = mock(DmEventPublisher.class);
	private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
	private Logger logger;

	@BeforeEach
	void attachAppender() {
		logger = (Logger) org.slf4j.LoggerFactory.getLogger(DmEventListener.class);
		appender.start();
		logger.addAppender(appender);
	}

	@AfterEach
	void detachAppender() {
		logger.detachAppender(appender);
		appender.stop();
	}

	@Test
	void 다섯_이벤트를_각각_보내는_쪽으로_넘긴다() {
		// given
		DmEventListener listener = new DmEventListener(new SyncTaskExecutor(), publisher);
		DmMessageCreatedEvent created = new DmMessageCreatedEvent(1L, 2L);
		DmMessageUpdatedEvent updated = new DmMessageUpdatedEvent(1L, 2L);
		DmRoomReadEvent read = new DmRoomReadEvent(1L, 3L, 2L);
		DmRoomUpdatedEvent room = new DmRoomUpdatedEvent(1L, Set.of(4L));
		DmImageFailedEvent failed = new DmImageFailedEvent(1L, 5L, 3L, "c");

		// when
		listener.on(created);
		listener.on(updated);
		listener.on(read);
		listener.on(room);
		listener.on(failed);

		// then
		verify(publisher).messageCreated(created);
		verify(publisher).messageUpdated(updated);
		verify(publisher).roomRead(read);
		verify(publisher).roomUpdated(room);
		verify(publisher).imageFailed(failed);
	}

	@Test
	void 실행기가_거절하면_예외_없이_경고만_남긴다() {
		// given
		TaskExecutor rejecting = task -> {
			throw new TaskRejectedException("full");
		};
		DmEventListener listener = new DmEventListener(rejecting, publisher);

		// when, then
		assertThatCode(() -> listener.on(new DmMessageCreatedEvent(1L, 2L))).doesNotThrowAnyException();
		verify(publisher, never()).messageCreated(any());
		assertThat(appender.list).singleElement().satisfies(e -> {
			assertThat(e.getLevel()).isEqualTo(Level.WARN);
			assertThat(e.getFormattedMessage()).isEqualTo("DM 이벤트 큐가 가득 차 건너뜀 type=dm.message.created");
			assertThat(e.getThrowableProxy()).isNull();
		});
	}

	@Test
	void 보내기_실패는_밖으로_새지_않고_요약만_남긴다() {
		// given
		willThrow(new IllegalStateException("secret-detail")).given(publisher).roomRead(any());
		DmEventListener listener = new DmEventListener(new SyncTaskExecutor(), publisher);

		// when, then
		assertThatCode(() -> listener.on(new DmRoomReadEvent(1L, 2L, 3L))).doesNotThrowAnyException();
		assertThat(appender.list).singleElement().satisfies(e -> {
			assertThat(e.getLevel()).isEqualTo(Level.ERROR);
			assertThat(e.getThrowableProxy()).isNull();
			assertThat(e.getFormattedMessage()).doesNotContain("secret");
		});
	}
}
