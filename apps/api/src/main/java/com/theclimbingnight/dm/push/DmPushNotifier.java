package com.theclimbingnight.dm.push;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.push.repository.PushTokenRepository;
import com.theclimbingnight.push.repository.UserPushToken;
import com.theclimbingnight.push.service.PushSender;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 새 DM 메시지의 푸시 문구와 받는 사람을 정해 {@link PushSender}로 보낸다. dmPushExecutor 스레드에서 불린다.
 * <p>{@code PushNotifier}처럼 새 읽기 전용 트랜잭션(REQUIRES_NEW)에서 읽고 끝낸 뒤 트랜잭션 밖에서 보낸다.
 * 같은 방·같은 사람에게 5초 안에 또 보내지 않도록 {@link DmPushThrottle}을 거친다.
 */
@Component
public class DmPushNotifier {

	static final int BODY_LIMIT = 50;
	private static final String GROUP_FALLBACK_TITLE = "단체 대화방";
	private static final String IMAGE_BODY = "사진을 보냈어요";
	private static final String WITHDRAWN_SENDER = "탈퇴한 사용자";

	private final PushSender sender;
	private final PushTokenRepository tokenRepository;
	private final DmMessageRepository messageRepository;
	private final DmRoomRepository roomRepository;
	private final DmRoomMemberRepository memberRepository;
	private final UserRepository userRepository;
	private final DmPushThrottle throttle;
	private final TransactionTemplate readTransaction;

	public DmPushNotifier(PushSender sender, PushTokenRepository tokenRepository, DmMessageRepository messageRepository,
			DmRoomRepository roomRepository, DmRoomMemberRepository memberRepository, UserRepository userRepository,
			DmPushThrottle throttle, PlatformTransactionManager transactionManager) {
		this.sender = sender;
		this.tokenRepository = tokenRepository;
		this.messageRepository = messageRepository;
		this.roomRepository = roomRepository;
		this.memberRepository = memberRepository;
		this.userRepository = userRepository;
		this.throttle = throttle;
		this.readTransaction = new TransactionTemplate(transactionManager);
		this.readTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
		this.readTransaction.setReadOnly(true);
	}

	/** 보낼 내용. */
	private record Plan(long roomId, String title, String body, List<UserPushToken> tokens) {
	}

	public void messageCreated(DmMessageCreatedEvent event) {
		Plan plan = readTransaction.execute(status -> plan(event));
		if (plan == null || plan.tokens().isEmpty()) {
			return;
		}
		Set<Long> allowedUsers = new LinkedHashSet<>();
		Set<Long> blockedUsers = new LinkedHashSet<>();
		List<String> tokens = new ArrayList<>();
		for (UserPushToken pair : plan.tokens()) {
			if (blockedUsers.contains(pair.userId())) {
				continue;
			}
			if (!allowedUsers.contains(pair.userId())) {
				if (!throttle.allow(plan.roomId(), pair.userId())) {
					blockedUsers.add(pair.userId());
					continue;
				}
				allowedUsers.add(pair.userId());
			}
			tokens.add(pair.token());
		}
		if (tokens.isEmpty()) {
			return;
		}
		sender.send(tokens, plan.title(), plan.body(), Map.of("type", "DM_MESSAGE", "roomId", plan.roomId()));
	}

	private Plan plan(DmMessageCreatedEvent event) {
		DmMessage message = messageRepository.findById(event.messageId()).orElse(null);
		if (message == null || message.getType() == DmMessageType.SYSTEM || message.getSenderId() == null
				|| message.isDeleted() || message.getStatus() != DmMessageStatus.VISIBLE) {
			return null;
		}
		DmRoom room = roomRepository.findById(message.getRoomId()).orElse(null);
		if (room == null) {
			return null;
		}
		long senderId = message.getSenderId();
		List<Long> recipients = memberRepository.findPushRecipientIds(event.roomId(), senderId);
		if (recipients.isEmpty()) {
			return null;
		}
		List<UserPushToken> tokens = tokenRepository.findTokensOfUsers(recipients);
		if (tokens.isEmpty()) {
			return null;
		}
		String nickname = userRepository.findById(senderId).map(User::getNickname).orElse(WITHDRAWN_SENDER);
		String text = message.getType() == DmMessageType.IMAGE ? IMAGE_BODY : truncate(message.getBody());
		if (room.getType() == DmRoomType.GROUP) {
			String title = room.getTitle() == null || room.getTitle().isBlank() ? GROUP_FALLBACK_TITLE : room.getTitle();
			return new Plan(event.roomId(), title, nickname + ": " + text, tokens);
		}
		return new Plan(event.roomId(), nickname, text, tokens);
	}

	/** 앞 50 코드 포인트만 남기고 넘치면 말줄임표를 붙인다. */
	private static String truncate(String body) {
		if (body == null) {
			return "";
		}
		if (body.codePointCount(0, body.length()) <= BODY_LIMIT) {
			return body;
		}
		return body.substring(0, body.offsetByCodePoints(0, BODY_LIMIT)) + "…";
	}
}
