package com.theclimbingnight.dm.push;

import com.theclimbingnight.common.FailureSummary;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import java.util.concurrent.RejectedExecutionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * 커밋된 새 메시지 이벤트만 받아 dmPushExecutor로 넘긴다. 푸시 실패는 본래 요청을 실패시키지 않는다.
 * PushEventListener처럼 예외 객체를 로그에 넘기지 않고 요약만 남긴다. 큐가 차면 DM 푸시만 버린다.
 */
@Component
public class DmPushListener {

	private static final Logger log = LoggerFactory.getLogger(DmPushListener.class);

	private final TaskExecutor executor;
	private final DmPushNotifier notifier;

	public DmPushListener(@Qualifier("dmPushExecutor") TaskExecutor executor, DmPushNotifier notifier) {
		this.executor = executor;
		this.notifier = notifier;
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(DmMessageCreatedEvent event) {
		try {
			executor.execute(() -> {
				try {
					notifier.messageCreated(event);
				} catch (RuntimeException e) {
					log.error("DM 푸시 처리 실패 failure={}", FailureSummary.of(e));
				}
			});
		} catch (RejectedExecutionException e) {
			log.warn("DM 푸시 큐가 가득 차 알림을 건너뜀");
		} catch (RuntimeException e) {
			log.error("DM 푸시 접수 실패 failure={}", FailureSummary.of(e));
		}
	}
}
