package com.theclimbingnight.dm.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.dm.service.event.DmMessageCreatedEvent;
import com.theclimbingnight.push.repository.PushTokenRepository;
import com.theclimbingnight.push.repository.UserPushToken;
import com.theclimbingnight.push.service.PushSender;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;

@ExtendWith(MockitoExtension.class)
class DmPushNotifierTest {

	private static final long ROOM = 7L;
	private static final long MESSAGE = 70L;
	private static final long SENDER = 1L;

	@Mock PushSender sender;
	@Mock PushTokenRepository tokenRepository;
	@Mock DmMessageRepository messageRepository;
	@Mock DmRoomRepository roomRepository;
	@Mock DmRoomMemberRepository memberRepository;
	@Mock UserRepository userRepository;
	@Captor ArgumentCaptor<Collection<String>> tokens;
	@Captor ArgumentCaptor<Map<String, Object>> data;
	DmPushNotifier notifier;

	@BeforeEach
	void setUp() {
		Clock clock = Clock.fixed(Instant.parse("2026-12-01T00:00:00Z"), ZoneOffset.UTC);
		notifier = new DmPushNotifier(sender, tokenRepository, messageRepository, roomRepository, memberRepository,
				userRepository, new DmPushThrottle(clock), mock(PlatformTransactionManager.class));
	}

	private DmMessage text(String body) {
		DmMessage message = DmMessage.text(ROOM, SENDER, body, "00000000-0000-0000-0000-000000000001");
		ReflectionTestUtils.setField(message, "id", MESSAGE);
		return message;
	}

	private void stub(DmMessage message, DmRoom room) {
		given(messageRepository.findById(MESSAGE)).willReturn(Optional.of(message));
		given(roomRepository.findById(ROOM)).willReturn(Optional.of(room));
		given(userRepository.findById(SENDER)).willReturn(Optional.of(User.create("민수")));
		given(memberRepository.findPushRecipientIds(ROOM, SENDER)).willReturn(List.of(2L, 3L));
		given(tokenRepository.findTokensOfUsers(List.of(2L, 3L))).willReturn(
				List.of(new UserPushToken(2L, "ExponentPushToken[a]"), new UserPushToken(3L, "ExponentPushToken[b]")));
	}

	private void created() {
		notifier.messageCreated(new DmMessageCreatedEvent(ROOM, MESSAGE));
	}

	private void sentWith(String title, String body) {
		verify(sender).send(tokens.capture(), eq(title), eq(body), data.capture());
		assertThat(tokens.getValue()).containsExactly("ExponentPushToken[a]", "ExponentPushToken[b]");
		assertThat(data.getValue()).isEqualTo(Map.of("type", "DM_MESSAGE", "roomId", ROOM));
	}

	@Test
	void 일대일은_보낸_사람_닉네임이_제목이고_글이_본문이다() {
		stub(text("안녕"), DmRoom.direct(1, 2, 1));

		created();

		sentWith("민수", "안녕");
	}

	@Test
	void 일대일_51자_글은_50자와_말줄임표로_자른다() {
		stub(text("가".repeat(51)), DmRoom.direct(1, 2, 1));

		created();

		sentWith("민수", "가".repeat(50) + "…");
	}

	@Test
	void 이모지가_섞여도_코드포인트_50개로_자른다() {
		String body = "😀".repeat(51);
		stub(text(body), DmRoom.direct(1, 2, 1));

		created();

		sentWith("민수", "😀".repeat(50) + "…");
	}

	@Test
	void 정확히_50자면_자르지_않는다() {
		stub(text("가".repeat(50)), DmRoom.direct(1, 2, 1));

		created();

		sentWith("민수", "가".repeat(50));
	}

	@Test
	void 이름_없는_단체방은_단체_대화방_제목에_닉네임을_본문_앞에_붙인다() {
		stub(text("안녕"), DmRoom.group(null, 1));

		created();

		sentWith("단체 대화방", "민수: 안녕");
	}

	@Test
	void 이름_있는_단체방은_방_이름이_제목이다() {
		stub(text("안녕"), DmRoom.group("등반팟", 1));

		created();

		sentWith("등반팟", "민수: 안녕");
	}

	@Test
	void 사진은_사진을_보냈어요이다() {
		DmMessage image = text(null);
		ReflectionTestUtils.setField(image, "type", DmMessageType.IMAGE);
		stub(image, DmRoom.group("등반팟", 1));

		created();

		sentWith("등반팟", "민수: 사진을 보냈어요");
	}

	@Test
	void 일대일_사진은_본문이_사진을_보냈어요이다() {
		DmMessage image = DmMessage.image(ROOM, SENDER, 5L, "00000000-0000-0000-0000-000000000002");
		ReflectionTestUtils.setField(image, "id", MESSAGE);
		stub(image, DmRoom.direct(1, 2, 1));

		created();

		sentWith("민수", "사진을 보냈어요");
	}

	@Test
	void 시스템_메시지는_보내지_않는다() {
		given(messageRepository.findById(MESSAGE))
				.willReturn(Optional.of(DmMessage.system(ROOM, DmSystemKind.CREATED, 1L, List.of(2L), null)));

		created();

		verify(sender, never()).send(anyCollection(), anyString(), anyString(), anyMap());
	}

	@Test
	void 지운_메시지와_숨겨진_메시지는_보내지_않는다() {
		DmMessage deleted = text("a");
		deleted.delete(Instant.parse("2026-12-01T00:00:00Z"));
		given(messageRepository.findById(MESSAGE)).willReturn(Optional.of(deleted));
		created();

		DmMessage hidden = text("a");
		hidden.hide(false);
		given(messageRepository.findById(MESSAGE)).willReturn(Optional.of(hidden));
		created();

		verify(sender, never()).send(anyCollection(), anyString(), anyString(), anyMap());
		assertThat(hidden.getStatus()).isNotEqualTo(DmMessageStatus.VISIBLE);
	}

	@Test
	void 받는_사람이_없거나_토큰이_없으면_보내지_않는다() {
		given(messageRepository.findById(MESSAGE)).willReturn(Optional.of(text("a")));
		given(roomRepository.findById(ROOM)).willReturn(Optional.of(DmRoom.direct(1, 2, 1)));
		given(memberRepository.findPushRecipientIds(ROOM, SENDER)).willReturn(List.of(2L));
		given(tokenRepository.findTokensOfUsers(List.of(2L))).willReturn(List.of());

		created();

		verify(sender, never()).send(anyCollection(), anyString(), anyString(), anyMap());
	}

	@Test
	void 같은_방_같은_사람은_5초_안에_건너뛰고_새_사람만_받는다() {
		stub(text("하나"), DmRoom.direct(1, 2, 1));
		created();
		verify(sender).send(any(), eq("민수"), eq("하나"), any());

		// 같은 시각에 다시: 2번·3번은 막히고 새로 온 4번만 받는다
		given(memberRepository.findPushRecipientIds(ROOM, SENDER)).willReturn(List.of(2L, 3L, 4L));
		given(tokenRepository.findTokensOfUsers(List.of(2L, 3L, 4L))).willReturn(List.of(
				new UserPushToken(2L, "ExponentPushToken[a]"), new UserPushToken(3L, "ExponentPushToken[b]"),
				new UserPushToken(4L, "ExponentPushToken[c]")));
		created();

		verify(sender, org.mockito.Mockito.times(2)).send(tokens.capture(), anyString(), anyString(), any());
		assertThat(tokens.getAllValues().get(1)).containsExactly("ExponentPushToken[c]");
	}

	@Test
	void 탈퇴한_보낸_사람은_탈퇴한_사용자로_표시한다() {
		DmMessage message = text("안녕");
		User withdrawn = User.create("민수");
		ReflectionTestUtils.setField(withdrawn, "nickname", null);
		given(messageRepository.findById(MESSAGE)).willReturn(Optional.of(message));
		given(roomRepository.findById(ROOM)).willReturn(Optional.of(DmRoom.direct(1, 2, 1)));
		given(userRepository.findById(SENDER)).willReturn(Optional.of(withdrawn));
		given(memberRepository.findPushRecipientIds(ROOM, SENDER)).willReturn(List.of(2L, 3L));
		given(tokenRepository.findTokensOfUsers(List.of(2L, 3L))).willReturn(
				List.of(new UserPushToken(2L, "ExponentPushToken[a]"), new UserPushToken(3L, "ExponentPushToken[b]")));

		created();

		sentWith("탈퇴한 사용자", "안녕");
	}
}
