package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.user.service.UserWithdrawnEvent;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.CloseStatus;

/** 탈퇴가 커밋되면 그 사용자의 연결을 모두 4003으로 닫는다. 앱은 다시 연결하려다 티켓 발급 401로 로그아웃한다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketWithdrawalListener {

	static final CloseStatus WITHDRAWN = new CloseStatus(4003);

	private final DmSocketRegistry registry;

	public DmSocketWithdrawalListener(DmSocketRegistry registry) {
		this.registry = registry;
	}

	@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
	public void on(UserWithdrawnEvent event) {
		registry.closeUser(event.userId(), WITHDRAWN);
	}
}
