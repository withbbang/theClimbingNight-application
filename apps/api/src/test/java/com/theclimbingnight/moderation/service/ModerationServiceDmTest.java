package com.theclimbingnight.moderation.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.auth.service.MutableClock;
import com.theclimbingnight.comment.repository.CommentRepository;
import com.theclimbingnight.comment.service.CommentCounter;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.service.DmImageCleanup;
import com.theclimbingnight.dm.service.DmReportContext;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.feed.service.PostResponseMapper;
import com.theclimbingnight.media.MediaUrls;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.moderation.dto.ReportDmMessageResponse;
import com.theclimbingnight.moderation.dto.ReportTargetActionRequest.Action;
import com.theclimbingnight.moderation.dto.ReportTargetResponse;
import com.theclimbingnight.moderation.entity.Report;
import com.theclimbingnight.moderation.entity.ReportReason;
import com.theclimbingnight.moderation.entity.ReportStatus;
import com.theclimbingnight.moderation.entity.ReportTargetType;
import com.theclimbingnight.moderation.repository.ReportRepository;
import com.theclimbingnight.moderation.repository.ReportTargetSummary;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class ModerationServiceDmTest {

	private static final Instant NOW = Instant.parse("2026-11-30T12:00:00Z");
	private static final long ADMIN = 1L;
	private static final long ROOM = 20L;
	private static final long MESSAGE_ID = 100L;
	private static final long REPORTER = 3L;

	@Mock ReportRepository reports;
	@Mock DmMessageRepository dmMessages;
	@Mock DmReportContext context;
	@Mock UserRepository users;
	@Mock UserAvatars avatars;
	@Mock ApplicationEventPublisher events;
	@Mock DmImageCleanup cleanup;

	private final MutableClock clock = new MutableClock(NOW);
	private ModerationService service;

	@BeforeEach
	void setUp() {
		service = new ModerationService(reports, mock(PostRepository.class), mock(CommentRepository.class),
				mock(CommentCounter.class), mock(PostMediaRepository.class), users, mock(MediaJobRepository.class),
				mock(MediaJobScheduler.class), mock(MediaStorage.class), mock(PostResponseMapper.class),
				mock(MediaUrls.class), avatars, mock(ProfileImageRepository.class), clock, dmMessages, context,
				cleanup, events);
	}

	private static DmMessage newMessage(DmMessageStatus status) {
		DmMessage message = DmMessage.text(ROOM, 7L, "본문", "00000000-0000-0000-0000-000000000001");
		ReflectionTestUtils.setField(message, "id", MESSAGE_ID);
		ReflectionTestUtils.setField(message, "status", status);
		return message;
	}

	private DmMessage message(DmMessageStatus status) {
		DmMessage message = newMessage(status);
		given(dmMessages.findByIdForUpdate(MESSAGE_ID)).willReturn(Optional.of(message));
		return message;
	}

	private Report openReport() {
		Report report = Report.open(REPORTER, ReportTargetType.DM_MESSAGE, MESSAGE_ID, ReportReason.SPAM, null);
		given(reports.findAllByTargetTypeAndTargetIdAndStatus(ReportTargetType.DM_MESSAGE, MESSAGE_ID,
				ReportStatus.OPEN)).willReturn(List.of(report));
		return report;
	}

	@Test
	void hide_sets_hidden() {
		DmMessage message = message(DmMessageStatus.VISIBLE);
		Report report = openReport();

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.HIDE);

		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.HIDDEN);
		assertThat(report.getStatus()).isEqualTo(ReportStatus.ACTIONED);
		assertThat(report.getHandledBy()).isEqualTo(ADMIN);
		verify(events).publishEvent(new DmMessageUpdatedEvent(ROOM, MESSAGE_ID));
	}

	@Test
	void restore_sets_visible() {
		DmMessage message = message(DmMessageStatus.HIDDEN);
		Report report = openReport();

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.RESTORE);

		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.VISIBLE);
		assertThat(report.getStatus()).isEqualTo(ReportStatus.DISMISSED);
		verify(events).publishEvent(new DmMessageUpdatedEvent(ROOM, MESSAGE_ID));
	}

	@Test
	void dismiss_releases_auto_hidden() {
		DmMessage message = message(DmMessageStatus.HIDDEN_PENDING);
		Report report = openReport();

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.DISMISS);

		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.VISIBLE);
		assertThat(report.getStatus()).isEqualTo(ReportStatus.DISMISSED);
		verify(events).publishEvent(new DmMessageUpdatedEvent(ROOM, MESSAGE_ID));
	}

	@Test
	void restore_and_dismiss_clean_up_deleted_image_after_closing_reports() {
		DmMessage message = message(DmMessageStatus.HIDDEN);
		Report report = openReport();
		org.mockito.Mockito.doAnswer(inv -> {
			assertThat(report.getStatus()).isEqualTo(ReportStatus.DISMISSED);
			return null;
		}).when(cleanup).dropIfDeletedAndUnreported(message);

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.RESTORE);
		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.DISMISS);

		verify(cleanup, org.mockito.Mockito.times(2)).dropIfDeletedAndUnreported(message);
	}

	@Test
	void hide_does_not_clean_up() {
		message(DmMessageStatus.VISIBLE);
		openReport();

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.HIDE);

		org.mockito.Mockito.verifyNoInteractions(cleanup);
	}

	@Test
	void dismiss_keeps_confirmed_hidden_and_visible() {
		DmMessage message = message(DmMessageStatus.HIDDEN);
		Report report = openReport();

		service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, Action.DISMISS);

		assertThat(message.getStatus()).isEqualTo(DmMessageStatus.HIDDEN);
		assertThat(report.getStatus()).isEqualTo(ReportStatus.DISMISSED);
		verify(events, never()).publishEvent(any(DmMessageUpdatedEvent.class));
	}

	@Test
	void profile_actions_on_dm_message_are_400() {
		for (Action action : List.of(Action.REMOVE_PROFILE_IMAGE, Action.CLEAR_BIO, Action.REMOVE_PROFILE)) {
			assertThatThrownBy(() -> service.act(ADMIN, ReportTargetType.DM_MESSAGE, MESSAGE_ID, action))
					.isInstanceOfSatisfying(BusinessException.class,
							e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED));
		}
	}

	@Test
	void list_includes_dm_context() {
		DmMessage message = newMessage(DmMessageStatus.HIDDEN_PENDING);
		Instant last = Instant.parse("2026-11-30T11:00:00Z");
		given(reports.findOpenTargets(PageRequest.of(0, 20))).willReturn(new PageImpl<>(
				List.of(new ReportTargetSummary(ReportTargetType.DM_MESSAGE, MESSAGE_ID, 1L, last)),
				PageRequest.of(0, 20), 1));
		Report report = Report.open(REPORTER, ReportTargetType.DM_MESSAGE, MESSAGE_ID, ReportReason.SPAM, "광고");
		given(reports.findAllByStatusAndTargetTypeAndTargetIdIn(ReportStatus.OPEN, ReportTargetType.DM_MESSAGE,
				List.of(MESSAGE_ID))).willReturn(List.of(report));
		given(reports.findAllByTargetTypeAndTargetIdInOrderByCreatedAtAscIdAsc(ReportTargetType.DM_MESSAGE,
				List.of(MESSAGE_ID))).willReturn(List.of(report));
		given(dmMessages.findAllById(List.of(MESSAGE_ID))).willReturn(List.of(message));
		DmAdminMessageResponse shown = new DmAdminMessageResponse(MESSAGE_ID, "TEXT", null, "본문", null,
				"HIDDEN_PENDING", false, last.atOffset(java.time.ZoneOffset.UTC), null);
		ReportDmMessageResponse dm = new ReportDmMessageResponse(ROOM, "GROUP", shown, List.of(), List.of());
		given(context.of(message, REPORTER)).willReturn(dm);

		PageResponse<ReportTargetResponse> page = service.list(0, 20);

		ReportTargetResponse target = page.items().get(0);
		assertThat(target.targetType()).isEqualTo("DM_MESSAGE");
		assertThat(target.targetStatus()).isEqualTo("HIDDEN_PENDING");
		assertThat(target.details()).containsExactly("광고");
		assertThat(target.dmMessage()).isSameAs(dm);
		assertThat(target.post()).isNull();
	}

	@Test
	void list_marks_deleted_message_as_deleted_and_keeps_context() {
		DmMessage message = newMessage(DmMessageStatus.VISIBLE);
		message.delete(Instant.parse("2026-11-30T10:00:00Z"));
		given(reports.findOpenTargets(PageRequest.of(0, 20))).willReturn(new PageImpl<>(
				List.of(new ReportTargetSummary(ReportTargetType.DM_MESSAGE, MESSAGE_ID, 1L,
						Instant.parse("2026-11-30T11:00:00Z"))), PageRequest.of(0, 20), 1));
		Report report = Report.open(REPORTER, ReportTargetType.DM_MESSAGE, MESSAGE_ID, ReportReason.SPAM, null);
		given(reports.findAllByStatusAndTargetTypeAndTargetIdIn(ReportStatus.OPEN, ReportTargetType.DM_MESSAGE,
				List.of(MESSAGE_ID))).willReturn(List.of(report));
		given(reports.findAllByTargetTypeAndTargetIdInOrderByCreatedAtAscIdAsc(ReportTargetType.DM_MESSAGE,
				List.of(MESSAGE_ID))).willReturn(List.of(report));
		given(dmMessages.findAllById(List.of(MESSAGE_ID))).willReturn(List.of(message));
		ReportDmMessageResponse dm = new ReportDmMessageResponse(ROOM, "GROUP", null, List.of(), List.of());
		given(context.of(message, REPORTER)).willReturn(dm);

		ReportTargetResponse target = service.list(0, 20).items().get(0);

		assertThat(target.targetStatus()).isEqualTo("DELETED");
		assertThat(target.dmMessage()).isSameAs(dm);
	}
}
