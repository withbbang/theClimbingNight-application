package com.theclimbingnight.auth.websession;

import com.theclimbingnight.user.service.UserWithdrawnEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 탈퇴 트랜잭션 안에서 동기 실행된다. 관리자 웹 세션을 모두 지운다. 웹이 아닌 실행(워커)에서도 돌도록 저장소만 쓴다. */
@Component
public class WebSessionWithdrawalListener {

	private final WebSessionRepository webSessionRepository;

	public WebSessionWithdrawalListener(WebSessionRepository webSessionRepository) {
		this.webSessionRepository = webSessionRepository;
	}

	@EventListener
	@Order(Ordered.HIGHEST_PRECEDENCE + 3)
	@Transactional
	public void on(UserWithdrawnEvent event) {
		webSessionRepository.deleteAllByUserId(event.userId());
	}
}
