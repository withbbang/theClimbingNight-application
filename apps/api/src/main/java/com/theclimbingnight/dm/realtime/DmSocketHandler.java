package com.theclimbingnight.dm.realtime;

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

	public DmSocketHandler(DmSocketRegistry registry) {
		this.registry = registry;
	}

	@Override
	public void afterConnectionEstablished(WebSocketSession session) throws Exception {
		if (!(session.getAttributes().get(DmSocketHandshakeInterceptor.USER_ID) instanceof Long userId)) {
			session.close(CloseStatus.POLICY_VIOLATION);
			return;
		}
		registry.register(userId, session);
	}

	@Override
	protected void handleTextMessage(WebSocketSession session, TextMessage message) {
	}

	@Override
	public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
		registry.unregister(session);
	}
}
