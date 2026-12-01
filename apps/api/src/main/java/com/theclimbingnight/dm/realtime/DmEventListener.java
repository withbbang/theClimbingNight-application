package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.common.FailureSummary;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import java.util.concurrent.RejectedExecutionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * 커밋된 DM 이벤트만 받아 dmEventExecutor로 넘긴다. 롤백된 이벤트는 오지 않는다. 보내기 실패는 본래 요청을 실패시키지 않는다.
 * 실패는 PushEventListener처럼 예외 객체 없이 요약만 남긴다. 큐가 차면 오는 TaskRejectedException은
 * RejectedExecutionException의 하위 타입이다.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmEventListener {

	private static final Logger log = LoggerFactory.getLogger(DmEventListener.class);

	private final TaskExecutor executor;
	private final DmEventPublisher publisher;

	public DmEventListener(@Qualifier("dmEventExecutor") TaskExecutor executor, DmEventPublisher publisher) {
		this.executor = executor;
		this.publisher = publisher;
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmMessageCreatedEvent event) {
		dispatch(DmEventPublisher.MESSAGE_CREATED, () -> publisher.messageCreated(event));
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmMessageUpdatedEvent event) {
		dispatch(DmEventPublisher.MESSAGE_UPDATED, () -> publisher.messageUpdated(event));
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmRoomReadEvent event) {
		dispatch(DmEventPublisher.ROOM_READ, () -> publisher.roomRead(event));
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmRoomUpdatedEvent event) {
		dispatch(DmEventPublisher.ROOM_UPDATED, () -> publisher.roomUpdated(event));
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmImageFailedEvent event) {
		dispatch(DmEventPublisher.IMAGE_FAILED, () -> publisher.imageFailed(event));
	}

	private void dispatch(String type, Runnable task) {
		try {
			executor.execute(() -> {
				try {
					task.run();
				} catch (RuntimeException e) {
					log.error("DM 이벤트 보내기 실패 type={} failure={}", type, FailureSummary.of(e));
				}
			});
		} catch (RejectedExecutionException e) {
			log.warn("DM 이벤트 큐가 가득 차 건너뜀 type={}", type);
		} catch (RuntimeException e) {
			log.error("DM 이벤트 접수 실패 type={} failure={}", type, FailureSummary.of(e));
		}
	}
}
