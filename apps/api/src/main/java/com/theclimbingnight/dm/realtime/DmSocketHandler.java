package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/** 서버 → 앱 한 방향. 연결되면 등록하고 닫히면 뺀다. 앱이 보낸 글은 무시한다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketHandler extends TextWebSocketHandler {

	private final DmSocketRegistry registry;
	private final UserRepository userRepository;

	public DmSocketHandler(DmSocketRegistry registry, UserRepository userRepository) {
		this.registry = registry;
		this.userRepository = userRepository;
	}

	@Override
	public void afterConnectionEstablished(WebSocketSession session) throws Exception {
		if (!(session.getAttributes().get(DmSocketHandshakeInterceptor.USER_ID) instanceof Long userId)) {
			session.close(CloseStatus.POLICY_VIOLATION);
			return;
		}
		registry.register(userId, session);
		// 핸드셰이크 검사 뒤 등록 전에 탈퇴가 커밋되면 closeUser가 이 연결을 못 보고 지나간다. 등록한 뒤 다시 본다.
		// findById는 짧은 읽기 전용 트랜잭션에서 새로 읽는다(open-in-view 꺼짐).
		if (userRepository.findById(userId).filter(User::isActive).isEmpty()) {
			registry.unregister(session);
			session.close(DmSocketWithdrawalListener.WITHDRAWN);
		}
	}

	@Override
	protected void handleTextMessage(WebSocketSession session, TextMessage message) {
	}

	@Override
	public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
		registry.unregister(session);
	}
}
