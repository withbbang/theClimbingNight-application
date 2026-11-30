package com.theclimbingnight.dm.realtime;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/**
 * 순수 WebSocket(STOMP·SockJS 없음). SockJS가 아니면 WebSocketConfigurationSupport가 스케줄러를 만들지 않는다.
 * Origin은 열어 둔다: 쿠키가 아니라 일회용 티켓으로 인증하고, RN이 보내는 Origin은 플랫폼마다 다르다.
 * AuthInterceptor는 HandlerMethod가 아닌 이 경로를 그냥 통과시킨다.
 */
@Configuration
@EnableWebSocket
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketConfig implements WebSocketConfigurer {

	public static final String PATH = "/api/v1/dm/ws";

	private final DmSocketHandler handler;
	private final DmSocketHandshakeInterceptor interceptor;

	public DmSocketConfig(DmSocketHandler handler, DmSocketHandshakeInterceptor interceptor) {
		this.handler = handler;
		this.interceptor = interceptor;
	}

	@Override
	public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
		registry.addHandler(handler, PATH).addInterceptors(interceptor).setAllowedOriginPatterns("*");
	}
}
