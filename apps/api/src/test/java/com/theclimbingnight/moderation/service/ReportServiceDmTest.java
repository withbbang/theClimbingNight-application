package com.theclimbingnight.moderation.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.theclimbingnight.comment.repository.CommentRepository;
import com.theclimbingnight.comment.service.CommentCounter;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.entity.DmSystemKind;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.moderation.dto.ReportCreateRequest;
import com.theclimbingnight.moderation.entity.ReportReason;
import com.theclimbingnight.moderation.entity.ReportStatus;
import com.theclimbingnight.moderation.entity.ReportTargetType;
import com.theclimbingnight.moderation.repository.ReportRepository;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class ReportServiceDmTest {

	private static final long REPORTER = 3L;
	private static final long SENDER = 7L;
	private static final long ROOM = 20L;
	private static final long MESSAGE_ID = 100L;

	@Mock ReportRepository reports;
	@Mock PostRepository posts;
	@Mock CommentRepository comments;
	@Mock CommentCounter counter;
	@Mock UserRepository users;
	@Mock UserBlockRepository blocks;
	@Mock MediaJobScheduler scheduler;
	@Mock ApplicationEventPublisher events;
	@Mock DmMessageRepository dmMessages;
	@Mock DmRoomMemberRepository dmMembers;
	@Mock com.theclimbingnight.moderation.repository.DmReportScopeRepository dmScopes;

	private ReportService service;

	@BeforeEach
	void setUp() {
		service = new ReportService(reports, posts, comments, counter, users, blocks, scheduler, events, dmMessages,
				dmMembers, dmScopes);
		org.mockito.Mockito.lenient().when(reports.saveAndFlush(any())).thenAnswer(inv -> {
			com.theclimbingnight.moderation.entity.Report report = inv.getArgument(0);
			ReflectionTestUtils.setField(report, "id", 555L);
			return report;
		});
	}

	private DmMessage message() {
		DmMessage message = DmMessage.text(ROOM, SENDER, "본문", "00000000-0000-0000-0000-000000000001");
		ReflectionTestUtils.setField(message, "id", MESSAGE_ID);
		given(dmMessages.findByIdForUpdate(MESSAGE_ID)).willReturn(Optional.of(message));
		return message;
	}

	private DmRoomMember member(long visibleFrom, boolean left) {
		DmRoomMember member = DmRoomMember.join(ROOM, REPORTER, visibleFrom, Instant.parse("2026-11-30T00:00:00Z"));
		if (left) {
			member.leave(MESSAGE_ID + 5, Instant.parse("2026-11-30T01:00:00Z"));
		}
		given(dmMembers.findByRoomIdAndUserId(ROOM, REPORTER)).willReturn(Optional.of(member));
		return member;
	}

	private void givenOpenCounts(Long first, Long... rest) {
		given(reports.countByTargetTypeAndTargetIdAndStatus(ReportTargetType.DM_MESSAGE, MESSAGE_ID,
				ReportStatus.OPEN)).willReturn(first, rest);
	}

	private static ReportCreateRequest request(ReportReason reason) {
		return new ReportCreateRequest(ReportTargetType.DM_MESSAGE, MESSAGE_ID, reason, null);
	}

	private static void assertNotFound(Runnable call) {
		assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_NOT_FOUND));
	}

	@Test
	void report_requires_visible_membership() {
		message();
		// 나간 방
		member(0, true);
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));
		// 초대 전 메시지(경계 id는 배타적이라 id == visibleFrom도 안 보인다)
		member(MESSAGE_ID, false);
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));
		// 멤버 행 없음
		given(dmMembers.findByRoomIdAndUserId(ROOM, REPORTER)).willReturn(Optional.empty());
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));

		verify(reports, never()).saveAndFlush(any());
	}

	@Test
	void report_missing_message_is_404() {
		given(dmMessages.findByIdForUpdate(MESSAGE_ID)).willReturn(Optional.empty());

		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));
	}

	@Test
	void report_own_message_is_report_self() {
		message();
		DmRoomMember member = DmRoomMember.join(ROOM, SENDER, 0, Instant.parse("2026-11-30T00:00:00Z"));
		given(dmMembers.findByRoomIdAndUserId(ROOM, SENDER)).willReturn(Optional.of(member));

		assertThatThrownBy(() -> service.submit(SENDER, request(ReportReason.SPAM)))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.REPORT_SELF));
		verify(reports, never()).saveAndFlush(any());
	}

	@Test
	void report_system_or_deleted_or_hidden_is_404() {
		DmMessage system = DmMessage.system(ROOM, DmSystemKind.CREATED, SENDER, List.of(REPORTER), "방");
		ReflectionTestUtils.setField(system, "id", MESSAGE_ID);
		given(dmMessages.findByIdForUpdate(MESSAGE_ID)).willReturn(Optional.of(system));
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));

		DmMessage deleted = message();
		deleted.delete(Instant.parse("2026-11-30T02:00:00Z"));
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));

		DmMessage hidden = message();
		hidden.hide(false);
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));

		DmMessage pending = message();
		pending.hide(true);
		assertNotFound(() -> service.submit(REPORTER, request(ReportReason.SPAM)));

		verify(reports, never()).saveAndFlush(any());
	}

	@Test
	void report_allowed_even_if_reporter_blocked_sender() {
		DmMessage message = message();
		member(0, false);
		givenOpenCounts(0L);

		service.submit(REPORTER, request(ReportReason.SPAM));

		verify(reports).saveAndFlush(any());
		org.mockito.ArgumentCaptor<com.theclimbingnight.moderation.entity.DmReportScope> scope = org.mockito.ArgumentCaptor
				.forClass(com.theclimbingnight.moderation.entity.DmReportScope.class);
		verify(dmScopes).save(scope.capture());
		assertThat(scope.getValue().getReportId()).isEqualTo(555L);
		assertThat(scope.getValue().getVisibleFromMessageId()).isEqualTo(0L);
		verifyNoInteractions(blocks);
		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.VISIBLE);
	}

	@Test
	void portrait_privacy_once_hides_pending() {
		DmMessage message = message();
		member(0, false);
		givenOpenCounts(0L);

		service.submit(REPORTER, request(ReportReason.PORTRAIT_PRIVACY));

		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.HIDDEN_PENDING);
		verify(events).publishEvent(new DmMessageUpdatedEvent(ROOM, MESSAGE_ID));
	}

	@Test
	void three_reporters_hide_pending_and_publish_updated() {
		DmMessage message = message();
		member(0, false);
		givenOpenCounts(1L, 2L);

		service.submit(REPORTER, request(ReportReason.SPAM));
		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.VISIBLE);
		verify(events, never()).publishEvent(any(DmMessageUpdatedEvent.class));

		service.submit(REPORTER, request(ReportReason.ABUSE));
		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.HIDDEN_PENDING);
		verify(events).publishEvent(new DmMessageUpdatedEvent(ROOM, MESSAGE_ID));
	}
}
