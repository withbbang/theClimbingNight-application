package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmRoomType;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmRoomUpdatedEvent;
import com.theclimbingnight.user.service.UserWithdrawnEvent;
import java.time.Clock;
import java.util.List;
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 탈퇴 트랜잭션 안에서 동기 실행된다. 활성 방을 모두 나간다(메시지는 지우지 않는다). 사용자 행은
 * UserService.withdraw가 이미 잠갔고, 방 행은 id 오름차순으로 잠근 뒤 활성 여부를 다시 확인한다.
 * 방 처리 뒤에 게시되지 않은 사진을 정리한다(dm_media는 방 뒤에 잠근다).
 * 의미는 DmRoomCommandService.leave와 같다: 단체방은 LEFT 시스템 메시지, 1:1은 보이는 범위를 닫는다.
 */
@Component
public class DmWithdrawalListener {

	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageWriter writer;
	private final ApplicationEventPublisher events;
	private final DmImageCleanup cleanup;
	private final Clock clock;

	public DmWithdrawalListener(DmRoomRepository rooms, DmRoomMemberRepository members, DmMessageWriter writer,
			ApplicationEventPublisher events, DmImageCleanup cleanup, Clock clock) {
		this.rooms = rooms;
		this.members = members;
		this.writer = writer;
		this.events = events;
		this.cleanup = cleanup;
		this.clock = clock;
	}

	@EventListener
	@Order(Ordered.HIGHEST_PRECEDENCE + 8)
	@Transactional
	public void on(UserWithdrawnEvent event) {
		long userId = event.userId();
		List<Long> roomIds = members.findActiveRoomIdsByUserId(userId).stream().sorted().toList();
		for (long roomId : roomIds) {
			DmRoom room = rooms.findByIdForUpdate(roomId).orElse(null);
			if (room == null) {
				continue;
			}
			DmRoomMember mine = members.findByRoomIdAndUserId(roomId, userId).filter(DmRoomMember::isActive)
					.orElse(null);
			if (mine == null) {
				continue;
			}
			long last = room.getLastMessageId() == null ? 0 : room.getLastMessageId();
			mine.leave(last, clock.instant());
			if (room.getType() == DmRoomType.DIRECT) {
				mine.resetVisibleFrom(last);
			} else {
				writer.append(room, DmMessage.system(roomId, DmSystemKind.LEFT, userId, List.of(), null));
			}
			events.publishEvent(new DmRoomUpdatedEvent(roomId, Set.of(userId)));
		}
		cleanup.dropPendingOf(userId);
	}
}
