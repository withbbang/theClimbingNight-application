package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.util.concurrent.ExecutionException;

import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.dto.DmTextSendRequest;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.support.TransactionTemplate;

/** 방 행 잠금이 같은 방의 보내기를 직렬화하는지 실제 DB 행 잠금으로 확인한다. */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:dm-send-ordering;MODE=MySQL;LOCK_TIMEOUT=10000")
class DmSendOrderingIntegrationTest {

	@Autowired DmMessageCommandService service;
	@Autowired DmRoomCommandService roomCommands;
	@Autowired DmMessageWriter writer;
	@Autowired UserRepository users;
	@Autowired DmRoomRepository rooms;
	@Autowired DmRoomMemberRepository members;
	@Autowired DmMessageRepository messages;
	@Autowired TransactionTemplate tx;
	@Autowired Clock clock;

	@Test
	void second_sender_waits_for_room_lock() throws Exception {
		User a = users.save(User.create("ordA"));
		User b = users.save(User.create("ordB"));
		DmRoom room = rooms.save(DmRoom.direct(a.getId(), b.getId(), a.getId()));
		members.save(DmRoomMember.join(room.getId(), a.getId(), 0, clock.instant()));
		members.save(DmRoomMember.join(room.getId(), b.getId(), 0, clock.instant()));
		CountDownLatch locked = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		try {
			CompletableFuture<Long> holder = CompletableFuture.supplyAsync(() -> tx.execute(status -> {
				DmRoom lockedRoom = rooms.findByIdForUpdate(room.getId()).orElseThrow();
				locked.countDown();
				try {
					release.await(20, TimeUnit.SECONDS);
				} catch (InterruptedException e) {
					throw new IllegalStateException(e);
				}
				return writer.append(lockedRoom,
						DmMessage.text(room.getId(), a.getId(), "first", UUID.randomUUID().toString())).getId();
			}));
			assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

			CompletableFuture<DmMessageResponse> waiting = CompletableFuture.supplyAsync(() -> service
					.send(b.getId(), room.getId(), new DmTextSendRequest(UUID.randomUUID().toString(), "second")));
			try {
				waiting.get(500, TimeUnit.MILLISECONDS);
				throw new AssertionError("두 번째 보내기가 방 잠금을 기다리지 않고 끝났다");
			} catch (TimeoutException expected) {
				// 잠금에 걸렸다.
			}

			release.countDown();
			long firstId = holder.get(20, TimeUnit.SECONDS);
			DmMessageResponse second = waiting.get(20, TimeUnit.SECONDS);
			assertThat(second.id()).isGreaterThan(firstId);
		} finally {
			release.countDown();
			messages.deleteAll(messages.findAll().stream().filter(m -> room.getId().equals(m.getRoomId())).toList());
			members.deleteAll(members.findAllByRoomId(room.getId()));
			rooms.deleteById(room.getId());
			users.deleteById(a.getId());
			users.deleteById(b.getId());
		}
	}

	@Test
	void 나가기가_방_잠금을_쥔_동안_시작한_일대일_보내기는_나가기_뒤에_404다() throws Exception {
		// given
		User a = users.save(User.create("ordLeaveA"));
		User b = users.save(User.create("ordLeaveB"));
		DmRoom room = rooms.save(DmRoom.direct(a.getId(), b.getId(), a.getId()));
		members.save(DmRoomMember.join(room.getId(), a.getId(), 0, clock.instant()));
		members.save(DmRoomMember.join(room.getId(), b.getId(), 0, clock.instant()));
		CountDownLatch locked = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		try {
			CompletableFuture<Void> leaving = CompletableFuture.runAsync(() -> tx.executeWithoutResult(status -> {
				rooms.findByIdForUpdate(room.getId()).orElseThrow();
				locked.countDown();
				try {
					release.await(20, TimeUnit.SECONDS);
				} catch (InterruptedException e) {
					throw new IllegalStateException(e);
				}
				roomCommands.leave(a.getId(), room.getId());
			}));
			assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

			// when
			CompletableFuture<DmMessageResponse> sending = CompletableFuture.supplyAsync(() -> service
					.send(a.getId(), room.getId(), new DmTextSendRequest(UUID.randomUUID().toString(), "늦은 글")));
			try {
				sending.get(500, TimeUnit.MILLISECONDS);
				throw new AssertionError("보내기가 방 잠금을 기다리지 않고 끝났다");
			} catch (TimeoutException expected) {
				// 잠금에 걸렸다.
			}
			release.countDown();
			leaving.get(20, TimeUnit.SECONDS);

			// then: 나가기가 커밋된 뒤의 멤버 상태로 판정한다
			try {
				sending.get(20, TimeUnit.SECONDS);
				throw new AssertionError("나간 방에 글이 들어갔다");
			} catch (ExecutionException e) {
				assertThat(e.getCause()).isInstanceOf(BusinessException.class);
				assertThat(((BusinessException) e.getCause()).getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND);
			}
			assertThat(messages.findAll().stream().filter(m -> room.getId().equals(m.getRoomId()))).isEmpty();
		} finally {
			release.countDown();
			messages.deleteAll(messages.findAll().stream().filter(m -> room.getId().equals(m.getRoomId())).toList());
			members.deleteAll(members.findAllByRoomId(room.getId()));
			rooms.deleteById(room.getId());
			users.deleteById(a.getId());
			users.deleteById(b.getId());
		}
	}
}
