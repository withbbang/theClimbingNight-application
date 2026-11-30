package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserService;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/** 실제 탈퇴(UserService.withdraw)를 커밋한 뒤 DM 방 상태를 다시 읽어 확인한다. 쓴 행은 끝에 지운다. */
@SpringBootTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DmWithdrawalFlowTest {

	@Autowired UserService userService;
	@Autowired UserRepository users;
	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired DmMessageWriter writer;
	@Autowired TransactionTemplate tx;
	@Autowired Clock clock;

	private final List<Long> userIds = new ArrayList<>();
	private final List<Long> roomIds = new ArrayList<>();

	@AfterEach
	void tearDown() {
		for (long roomId : roomIds) {
			messages.deleteAll(messages.findAll().stream().filter(m -> roomId == m.getRoomId()).toList());
			members.deleteAll(members.findAllByRoomId(roomId));
			rooms.deleteById(roomId);
		}
		userIds.forEach(users::deleteById);
	}

	private List<DmMessage> messagesOf(long roomId) {
		return messages.findAll().stream().filter(m -> m.getRoomId() == roomId).toList();
	}

	@Test
	void withdrawal_leaves_group_and_direct_and_keeps_messages() {
		User leaving = users.save(User.create("dmWdLeave"));
		User a = users.save(User.create("dmWdA"));
		User b = users.save(User.create("dmWdB"));
		userIds.addAll(List.of(leaving.getId(), a.getId(), b.getId()));
		long me = leaving.getId();

		long groupId = tx.execute(s -> {
			DmRoom group = rooms.save(DmRoom.group("탈퇴방", a.getId()));
			for (long id : List.of(me, a.getId(), b.getId())) {
				members.save(DmRoomMember.join(group.getId(), id, 0, clock.instant()));
			}
			DmRoom locked = rooms.findByIdForUpdate(group.getId()).orElseThrow();
			writer.append(locked, DmMessage.text(group.getId(), a.getId(), "안녕", UUID.randomUUID().toString()));
			roomIds.add(group.getId());
			return group.getId();
		});
		long directId = tx.execute(s -> {
			DmRoom direct = rooms.save(DmRoom.direct(Math.min(me, a.getId()), Math.max(me, a.getId()), a.getId()));
			members.save(DmRoomMember.join(direct.getId(), me, 0, clock.instant()));
			members.save(DmRoomMember.join(direct.getId(), a.getId(), 0, clock.instant()));
			DmRoom locked = rooms.findByIdForUpdate(direct.getId()).orElseThrow();
			writer.append(locked, DmMessage.text(direct.getId(), a.getId(), "1:1", UUID.randomUUID().toString()));
			roomIds.add(direct.getId());
			return direct.getId();
		});

		userService.withdraw(me);

		DmRoomMember groupRow = members.findByRoomIdAndUserId(groupId, me).orElseThrow();
		DmRoomMember directRow = members.findByRoomIdAndUserId(directId, me).orElseThrow();
		assertThat(groupRow.isActive()).isFalse();
		assertThat(directRow.isActive()).isFalse();
		assertThat(members.findByRoomIdAndUserId(groupId, a.getId()).orElseThrow().isActive()).isTrue();
		List<DmMessage> groupMessages = messagesOf(groupId);
		assertThat(groupMessages).hasSize(2);
		assertThat(groupMessages).anySatisfy(m -> {
			assertThat(m.getType()).isEqualTo(DmMessageType.SYSTEM);
			assertThat(m.getSystemPayload().kind()).isEqualTo(DmSystemKind.LEFT);
			assertThat(m.getSystemPayload().actorId()).isEqualTo(me);
		});
		assertThat(groupMessages).anySatisfy(m -> assertThat(m.getBody()).isEqualTo("안녕"));
		List<DmMessage> directMessages = messagesOf(directId);
		assertThat(directMessages).hasSize(1);
		assertThat(directRow.getVisibleFromMessageId()).isEqualTo(directMessages.get(0).getId());
	}
}
