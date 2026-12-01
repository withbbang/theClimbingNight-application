package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.CursorResponse;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.DmCursor;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmMessageQueryServiceTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final String CID = "123e4567-e89b-12d3-a456-426614174000";

	@Mock UserRepository users;
	@Mock DmRoomRepository rooms;
	@Mock DmRoomMemberRepository members;
	@Mock DmMessageRepository messages;
	@Mock UserAvatars avatars;

	private DmMessageQueryService service;

	@BeforeEach
	void setUp() {
		service = new DmMessageQueryService(messages, new DmAccess(rooms, members),
				new DmMessageMapper(users, avatars,
				org.mockito.Mockito.mock(com.theclimbingnight.dm.repository.DmMediaRepository.class),
				org.mockito.Mockito.mock(com.theclimbingnight.dm.service.DmImageUrls.class)));
		lenient().when(members.findByRoomIdAndUserId(7L, 3L)).thenReturn(Optional.of(DmRoomMember.join(7, 3, 40, NOW)));
		lenient().when(users.findAllById(anyCollection())).thenAnswer(inv -> {
			Iterable<Long> ids = inv.getArgument(0);
			List<User> result = new ArrayList<>();
			ids.forEach(id -> {
				User u = user(id);
				if (id == 9L) {
					u.withdraw(NOW);
				}
				result.add(u);
			});
			return result;
		});
		lenient().when(avatars.of(anyCollection())).thenReturn(new HashMap<>());
	}

	private static User user(long id) {
		User user = User.create("u" + id);
		ReflectionTestUtils.setField(user, "id", id);
		return user;
	}

	private static DmMessage text(long id, long senderId) {
		DmMessage m = DmMessage.text(7, senderId, "본문" + id, CID);
		ReflectionTestUtils.setField(m, "id", id);
		ReflectionTestUtils.setField(m, "createdAt", NOW);
		return m;
	}

	private static List<DmMessage> descending(long from, int count) {
		List<DmMessage> list = new ArrayList<>();
		for (int i = 0; i < count; i++) {
			list.add(text(from - i, 3));
		}
		return list;
	}

	@Test
	void invitee_never_sees_pre_invite_messages() {
		given(messages.findPageBefore(eq(7L), eq(40L), eq(Long.MAX_VALUE), any(Pageable.class)))
				.willReturn(List.of(text(41, 5)));
		given(messages.findPageAfter(eq(7L), eq(40L), eq(10L), any(Pageable.class))).willReturn(List.of(text(41, 5)));

		CursorResponse<DmMessageResponse> before = service.list(3, 7, null, null, 20);
		CursorResponse<DmMessageResponse> after = service.list(3, 7, null, 10L, 20);

		// 경계(40) 이전은 저장소에 visibleFrom으로 넘겨 자른다. 초대 메시지(41)는 보인다.
		assertThat(before.items()).extracting(DmMessageResponse::id).containsExactly(41L);
		assertThat(after.items()).extracting(DmMessageResponse::id).containsExactly(41L);
		verify(messages).findPageBefore(eq(7L), eq(40L), anyLong(), any(Pageable.class));
		verify(messages).findPageAfter(eq(7L), eq(40L), eq(10L), any(Pageable.class));
	}

	@Test
	void before_uses_cursor_and_next_cursor_is_smallest_id() {
		given(messages.findPageBefore(eq(7L), eq(40L), eq(60L), any(Pageable.class))).willReturn(descending(59, 3));

		CursorResponse<DmMessageResponse> page = service.list(3, 7, DmCursor.encode(60), null, 2);

		assertThat(page.items()).extracting(DmMessageResponse::id).containsExactly(59L, 58L);
		assertThat(DmCursor.decode(page.nextCursor())).contains(58L);
		ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
		verify(messages).findPageBefore(eq(7L), eq(40L), eq(60L), captor.capture());
		assertThat(captor.getValue().getPageSize()).isEqualTo(3);
	}

	@Test
	void before_last_page_has_no_next_cursor() {
		given(messages.findPageBefore(eq(7L), eq(40L), eq(Long.MAX_VALUE), any(Pageable.class)))
				.willReturn(descending(45, 2));

		assertThat(service.list(3, 7, null, null, 2).nextCursor()).isNull();
	}

	@Test
	void after_returns_decimal_next_cursor_when_more() {
		List<DmMessage> found = new ArrayList<>();
		for (long id = 50; id <= 150; id++) {
			found.add(text(id, 3));
		}
		given(messages.findPageAfter(eq(7L), eq(40L), eq(49L), any(Pageable.class))).willReturn(found);

		CursorResponse<DmMessageResponse> page = service.list(3, 7, null, 49L, 5);

		// size는 무시하고 100개, 한 개 더 있으니 마지막 id
		assertThat(page.items()).hasSize(100);
		assertThat(page.items().get(0).id()).isEqualTo(50L);
		assertThat(page.nextCursor()).isEqualTo("149");
		ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
		verify(messages).findPageAfter(eq(7L), eq(40L), eq(49L), captor.capture());
		assertThat(captor.getValue().getPageSize()).isEqualTo(101);
	}

	@Test
	void after_without_more_has_null_next_cursor() {
		given(messages.findPageAfter(eq(7L), eq(40L), eq(49L), any(Pageable.class))).willReturn(List.of(text(50, 3)));

		assertThat(service.list(3, 7, null, 49L, 20).nextCursor()).isNull();
	}

	@Test
	void deleted_and_hidden_have_null_body() {
		DmMessage deleted = text(44, 3);
		deleted.delete(NOW);
		DmMessage hidden = text(43, 5);
		hidden.hide(true);
		given(messages.findPageBefore(eq(7L), eq(40L), eq(Long.MAX_VALUE), any(Pageable.class)))
				.willReturn(List.of(deleted, hidden, text(42, 3)));

		List<DmMessageResponse> items = service.list(3, 7, null, null, 20).items();

		assertThat(items.get(0).body()).isNull();
		assertThat(items.get(0).status()).isEqualTo("DELETED");
		assertThat(items.get(1).body()).isNull();
		assertThat(items.get(1).status()).isEqualTo("HIDDEN_PENDING");
		assertThat(items.get(2).body()).isEqualTo("본문42");
	}

	@Test
	void withdrawn_sender_has_null_nickname() {
		given(messages.findPageBefore(eq(7L), eq(40L), eq(Long.MAX_VALUE), any(Pageable.class)))
				.willReturn(List.of(text(42, 9)));

		DmMessageResponse item = service.list(3, 7, null, null, 20).items().get(0);

		assertThat(item.sender().id()).isEqualTo(9L);
		assertThat(item.sender().nickname()).isNull();
		assertThat(item.sender().avatarUrl()).isNull();
	}

	@Test
	void not_member_404() {
		assertThatThrownBy(() -> service.list(4, 7, null, null, 20)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND));
	}
}
