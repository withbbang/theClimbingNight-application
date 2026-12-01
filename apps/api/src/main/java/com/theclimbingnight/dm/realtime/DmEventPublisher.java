package com.theclimbingnight.dm.realtime;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.realtime.dto.DmImageFailedEventData;
import com.theclimbingnight.dm.realtime.dto.DmMessageEventData;
import com.theclimbingnight.dm.realtime.dto.DmRoomReadEventData;
import com.theclimbingnight.dm.realtime.dto.DmRoomUpdatedEventData;
import com.theclimbingnight.dm.realtime.dto.DmSocketEvent;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.service.DmMessageMapper;
import com.theclimbingnight.dm.service.event.DmImageFailedEvent;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.dm.service.event.DmRoomReadEvent;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * DM 이벤트마다 받는 사람과 내용을 정해 열린 연결로 보낸다. 커밋 뒤 dmEventExecutor 스레드에서 불린다.
 * <p>PushNotifier처럼 조회는 새 읽기 전용 트랜잭션(REQUIRES_NEW)에서 끝내고, JSON 만들기와 보내기는 트랜잭션 밖에서 한다.
 * 바뀐 메시지는 이벤트에 상태를 싣지 않고 여기서 다시 읽어 마지막 상태를 보낸다. JSON은 MVC와 같은 JsonMapper 빈으로
 * 만들어 {@code createdAt} 형식이 REST 응답과 같다.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class DmEventPublisher {

	static final String MESSAGE_CREATED = "dm.message.created";
	static final String MESSAGE_UPDATED = "dm.message.updated";
	static final String ROOM_READ = "dm.room.read";
	static final String ROOM_UPDATED = "dm.room.updated";
	static final String IMAGE_FAILED = "dm.image.failed";

	/** 보낸 사람이 아닌 사람의 시점. 사용자 id는 1부터라 누구의 글도 내 글로 보지 않는다(clientMessageId 없음). */
	private static final long NOBODY = 0L;

	private final DmSocketRegistry registry;
	private final DmMessageRepository messages;
	private final DmRoomMemberRepository members;
	private final DmMessageMapper mapper;
	private final JsonMapper jsonMapper;
	private final TransactionTemplate readTransaction;

	public DmEventPublisher(DmSocketRegistry registry, DmMessageRepository messages, DmRoomMemberRepository members,
			DmMessageMapper mapper, JsonMapper jsonMapper, PlatformTransactionManager transactionManager) {
		this.registry = registry;
		this.messages = messages;
		this.members = members;
		this.mapper = mapper;
		this.jsonMapper = jsonMapper;
		this.readTransaction = new TransactionTemplate(transactionManager);
		this.readTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
		this.readTransaction.setReadOnly(true);
	}

	/** 같은 내용을 받는 사람 묶음. */
	private record Delivery(Collection<Long> userIds, DmSocketEvent event) {
	}

	/** 보낸 사람(다른 기기 포함)에게는 clientMessageId를 담고, 나머지에게는 같은 내용을 보낸다. */
	public void messageCreated(DmMessageCreatedEvent event) {
		deliver(read(() -> {
			DmMessage message = messages.findById(event.messageId()).orElse(null);
			if (message == null) {
				return List.of();
			}
			Set<Long> recipients = viewersOf(event.roomId(), message.getId());
			Long senderId = message.getSenderId();
			List<Delivery> deliveries = new ArrayList<>();
			if (senderId != null && recipients.remove(senderId)) {
				deliveries.add(new Delivery(List.of(senderId), messageEvent(MESSAGE_CREATED, event.roomId(),
						message, senderId)));
			}
			if (!recipients.isEmpty()) {
				deliveries.add(new Delivery(recipients, messageEvent(MESSAGE_CREATED, event.roomId(), message,
						NOBODY)));
			}
			return deliveries;
		}));
	}

	/** 삭제·숨김·복원. 커밋 뒤 다시 읽은 메시지를 모두에게 같은 내용으로 보낸다. */
	public void messageUpdated(DmMessageUpdatedEvent event) {
		deliver(read(() -> messages.findById(event.messageId())
				.map(message -> List.of(new Delivery(viewersOf(event.roomId(), message.getId()),
						messageEvent(MESSAGE_UPDATED, event.roomId(), message, NOBODY))))
				.orElse(List.of())));
	}

	public void roomRead(DmRoomReadEvent event) {
		deliver(read(() -> List.of(new Delivery(activeMembers(event.roomId()), new DmSocketEvent(ROOM_READ,
				new DmRoomReadEventData(event.roomId(), event.userId(), event.lastReadMessageId()))))));
	}

	/** 방금 나간 사람(alsoNotifyUserIds)도 받아 목록에서 방을 치운다. */
	public void roomUpdated(DmRoomUpdatedEvent event) {
		deliver(read(() -> {
			Set<Long> recipients = activeMembers(event.roomId());
			recipients.addAll(event.alsoNotifyUserIds());
			return List.of(new Delivery(recipients,
					new DmSocketEvent(ROOM_UPDATED, new DmRoomUpdatedEventData(event.roomId()))));
		}));
	}

	/** 사진을 메시지로 만들지 못했다. 올린 사람의 연결에만 보낸다(조회 없음). */
	public void imageFailed(DmImageFailedEvent event) {
		deliver(List.of(new Delivery(List.of(event.uploaderId()), new DmSocketEvent(IMAGE_FAILED,
				new DmImageFailedEventData(event.roomId(), event.mediaId(), event.clientMessageId())))));
	}

	private DmSocketEvent messageEvent(String type, long roomId, DmMessage message, long viewerId) {
		return new DmSocketEvent(type,
				new DmMessageEventData(roomId, mapper.toResponses(List.of(message), viewerId).get(0)));
	}

	/** 활성 멤버 중 이 메시지를 볼 수 있는 사람(visibleFrom은 배타적 경계). */
	private Set<Long> viewersOf(long roomId, long messageId) {
		Set<Long> result = new LinkedHashSet<>();
		for (DmRoomMember member : members.findAllByRoomId(roomId)) {
			if (member.isActive() && member.getVisibleFromMessageId() < messageId) {
				result.add(member.getUserId());
			}
		}
		return result;
	}

	private Set<Long> activeMembers(long roomId) {
		Set<Long> result = new LinkedHashSet<>();
		for (DmRoomMember member : members.findAllByRoomId(roomId)) {
			if (member.isActive()) {
				result.add(member.getUserId());
			}
		}
		return result;
	}

	private List<Delivery> read(Supplier<List<Delivery>> query) {
		List<Delivery> result = readTransaction.execute(status -> query.get());
		return result == null ? List.of() : result;
	}

	private void deliver(List<Delivery> deliveries) {
		for (Delivery delivery : deliveries) {
			if (!delivery.userIds().isEmpty()) {
				registry.send(delivery.userIds(), jsonMapper.writeValueAsString(delivery.event()));
			}
		}
	}
}
