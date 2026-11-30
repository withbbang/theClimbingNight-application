package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.Map;
import java.util.OptionalLong;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

/** 쿼리 {@code ticket}을 한 번 쓰고, 활성 사용자면 {@code dmUserId} 속성에 넣는다. 아니면 401로 거절한다. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmSocketHandshakeInterceptor implements HandshakeInterceptor {

	public static final String USER_ID = "dmUserId";

	private final DmSocketTickets tickets;
	private final UserRepository userRepository;

	public DmSocketHandshakeInterceptor(DmSocketTickets tickets, UserRepository userRepository) {
		this.tickets = tickets;
		this.userRepository = userRepository;
	}

	@Override
	public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler,
			Map<String, Object> attributes) {
		String ticket = UriComponentsBuilder.fromUri(request.getURI()).build().getQueryParams().getFirst("ticket");
		OptionalLong userId = tickets.consume(ticket);
		if (userId.isEmpty() || userRepository.findById(userId.getAsLong()).filter(User::isActive).isEmpty()) {
			response.setStatusCode(HttpStatus.UNAUTHORIZED);
			return false;
		}
		attributes.put(USER_ID, userId.getAsLong());
		return true;
	}

	@Override
	public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler,
			@Nullable Exception exception) {
	}
}
