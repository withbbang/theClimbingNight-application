package com.theclimbingnight.moderation.service;

import com.theclimbingnight.comment.entity.Comment;
import com.theclimbingnight.comment.entity.CommentStatus;
import com.theclimbingnight.comment.repository.CommentRepository;
import com.theclimbingnight.comment.service.CommentCounter;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.service.DmImageCleanup;
import com.theclimbingnight.dm.service.DmReportContext;
import com.theclimbingnight.dm.service.event.DmMessageUpdatedEvent;
import com.theclimbingnight.feed.dto.PostAuthorResponse;
import com.theclimbingnight.feed.dto.PostResponse;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostMediaStatus;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.feed.service.PostResponseMapper;
import com.theclimbingnight.media.MediaUrls;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.moderation.dto.ReportCommentResponse;
import com.theclimbingnight.moderation.dto.ReportDmMessageResponse;
import com.theclimbingnight.moderation.dto.ReportTargetActionRequest.Action;
import com.theclimbingnight.moderation.dto.ReportTargetResponse;
import com.theclimbingnight.moderation.entity.Report;
import com.theclimbingnight.moderation.entity.ReportReason;
import com.theclimbingnight.moderation.entity.ReportStatus;
import com.theclimbingnight.moderation.entity.ReportTargetType;
import com.theclimbingnight.moderation.repository.ReportRepository;
import com.theclimbingnight.moderation.repository.ReportTargetSummary;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.profile.entity.ProfileImage;
import com.theclimbingnight.profile.repository.ProfileImageRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 운영진의 신고 목록과 조치(숨김·복원·기각). 게시물 상태를 바꾸는 조치는 모두 게시물 행을 잠근 뒤 상태를 보고,
 * 댓글 조치는 게시물 행 다음 댓글 행을 잠근다. 댓글 조치는 사진 작업을 만들지 않는다.
 */
@Service
@Transactional(readOnly = true)
public class ModerationService {

	static final Duration QUARANTINE_URL_TTL = Duration.ofMinutes(5);
	private static final String DELETED = "DELETED";

	private final ReportRepository reports;
	private final PostRepository posts;
	private final CommentRepository comments;
	private final CommentCounter counter;
	private final PostMediaRepository mediaRepository;
	private final UserRepository users;
	private final MediaJobRepository jobs;
	private final MediaJobScheduler scheduler;
	private final MediaStorage storage;
	private final PostResponseMapper mapper;
	private final MediaUrls urls;
	private final UserAvatars avatars;
	private final ProfileImageRepository profileImages;
	private final Clock clock;
	private final DmMessageRepository dmMessages;
	private final DmReportContext dmContext;
	private final DmImageCleanup dmCleanup;
	private final ApplicationEventPublisher events;

	public ModerationService(ReportRepository reports, PostRepository posts, CommentRepository comments,
			CommentCounter counter, PostMediaRepository mediaRepository, UserRepository users, MediaJobRepository jobs, MediaJobScheduler scheduler, MediaStorage storage,
			PostResponseMapper mapper, MediaUrls urls, UserAvatars avatars, ProfileImageRepository profileImages, Clock clock,
			DmMessageRepository dmMessages, DmReportContext dmContext, DmImageCleanup dmCleanup, ApplicationEventPublisher events) {
		this.reports = reports;
		this.posts = posts;
		this.comments = comments;
		this.counter = counter;
		this.mediaRepository = mediaRepository;
		this.users = users;
		this.jobs = jobs;
		this.scheduler = scheduler;
		this.storage = storage;
		this.mapper = mapper;
		this.urls = urls;
		this.avatars = avatars;
		this.profileImages = profileImages;
		this.clock = clock;
		this.dmMessages = dmMessages;
		this.dmContext = dmContext;
		this.dmCleanup = dmCleanup;
		this.events = events;
	}

	/** 열린 신고가 있는 대상만, 최근 신고순. 차단 관계와 무관하다. */
	public PageResponse<ReportTargetResponse> list(int page, int size) {
		Page<ReportTargetSummary> summaries = reports.findOpenTargets(PageRequest.of(page, size));
		List<Long> postIds = idsOf(summaries, ReportTargetType.POST);
		List<Long> commentIds = idsOf(summaries, ReportTargetType.COMMENT);
		List<Long> userIds = idsOf(summaries, ReportTargetType.USER);
		List<Long> dmIds = idsOf(summaries, ReportTargetType.DM_MESSAGE);
		Map<ReportTargetType, Map<Long, List<Report>>> open = new EnumMap<>(ReportTargetType.class);
		open.put(ReportTargetType.POST, openReports(ReportTargetType.POST, postIds));
		open.put(ReportTargetType.COMMENT, openReports(ReportTargetType.COMMENT, commentIds));
		open.put(ReportTargetType.USER, openReports(ReportTargetType.USER, userIds));
		open.put(ReportTargetType.DM_MESSAGE, openReports(ReportTargetType.DM_MESSAGE, dmIds));
		Map<Long, DmMessage> dmById = dmIds.isEmpty() ? Map.of()
				: dmMessages.findAllById(dmIds).stream().collect(Collectors.toMap(DmMessage::getId, Function.identity()));
		dmContext.preloadRooms(dmById.values());
		Map<Long, Long> firstReporters = firstReporters(dmIds);
		Map<Long, Comment> commentById = commentIds.isEmpty() ? Map.of()
				: comments.findAllById(commentIds).stream().collect(Collectors.toMap(Comment::getId, Function.identity()));
		// 댓글 대상은 원 게시물도 함께 보여 준다.
		List<Long> shownPostIds = new ArrayList<>(postIds);
		commentById.values().stream().map(Comment::getPostId).distinct().filter(id -> !postIds.contains(id))
				.forEach(shownPostIds::add);
		Map<Long, Post> postById = shownPostIds.isEmpty() ? Map.of()
				: posts.findAllById(shownPostIds).stream().collect(Collectors.toMap(Post::getId, Function.identity()));
		Map<Long, List<PostMedia>> mediaByPost = shownPostIds.isEmpty() ? Map.of()
				: mediaRepository.findAllByPostIdInOrderBySortOrder(shownPostIds).stream()
						.collect(Collectors.groupingBy(PostMedia::getPostId));
		Set<Long> cleanupFailed = postIds.isEmpty() ? Set.of() : Set.copyOf(jobs.findPostIdsWithFailedCleanup(postIds));
		Set<Long> wantedUsers = new HashSet<>(userIds);
		postById.values().forEach(p -> wantedUsers.add(p.getAuthorId()));
		commentById.values().forEach(c -> wantedUsers.add(c.getAuthorId()));
		Map<Long, User> userById = wantedUsers.isEmpty() ? Map.of()
				: users.findAllById(wantedUsers).stream().collect(Collectors.toMap(User::getId, Function.identity()));
		Map<Long, ProfileImageUrls> images = avatars.of(wantedUsers);
		return PageResponse.from(summaries, s -> {
			List<Report> targetReports = open.get(s.targetType()).getOrDefault(s.targetId(), List.of());
			return switch (s.targetType()) {
				case POST -> postTarget(s, targetReports, postById.get(s.targetId()), mediaByPost, userById,
						images, cleanupFailed.contains(s.targetId()));
				case COMMENT -> commentTarget(s, targetReports, commentById.get(s.targetId()), postById,
						mediaByPost, userById, images);
				case USER -> userTarget(s, targetReports, userById.get(s.targetId()), images);
				case DM_MESSAGE -> dmTarget(s, targetReports, dmById.get(s.targetId()),
						firstReporters.get(s.targetId()));
			};
		});
	}

	@Transactional
	public void act(long adminId, ReportTargetType targetType, long targetId, Action action) {
		boolean profileAction = action == Action.REMOVE_PROFILE_IMAGE || action == Action.CLEAR_BIO
				|| action == Action.REMOVE_PROFILE;
		if (targetType == ReportTargetType.USER ? !profileAction && action != Action.DISMISS : profileAction) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		boolean comment = targetType == ReportTargetType.COMMENT;
		boolean dm = targetType == ReportTargetType.DM_MESSAGE;
		// reports.handled_by 외래키 검사가 운영진 users 행에 공유 잠금을 건다. 대상 행보다 먼저 잠가 탈퇴(사용자 → 게시물)와
		// 순서를 맞춘다. 프로필 조치는 대상 사용자 행과 함께 id 오름차순으로 잠근다. DM 메시지 조치는 탈퇴가 메시지 행을
		// 잠그지 않아 순환이 없으므로 메시지 행만 잠근다.
		Optional<User> target = Optional.empty();
		if (profileAction) {
			target = lockAdminAndUser(adminId, targetId);
		}
		else if (!dm) {
			lockAdmin(adminId);
		}
		switch (action) {
			case HIDE -> {
				if (dm) {
					hideDmMessage(targetId);
				}
				else if (comment) {
					hideComment(targetId);
				}
				else {
					hide(lockedPost(targetId));
				}
				close(targetType, targetId, ReportStatus.ACTIONED, adminId);
			}
			case RESTORE -> {
				if (dm) {
					restoreDmMessage(targetId);
				}
				else if (comment) {
					restoreComment(targetId);
				}
				else {
					restore(lockedPost(targetId));
				}
				close(targetType, targetId, ReportStatus.DISMISSED, adminId);
				if (dm) {
					cleanupDeletedDmImage(targetId);
				}
			}
			case DISMISS -> {
				if (targetType == ReportTargetType.POST) {
					releaseAutoHidden(targetId);
				}
				else if (comment) {
					releaseAutoHiddenComment(targetId);
				}
				else if (dm) {
					releaseAutoHiddenDmMessage(targetId);
				}
				close(targetType, targetId, ReportStatus.DISMISSED, adminId);
				if (dm) {
					cleanupDeletedDmImage(targetId);
				}
			}
			case REMOVE_PROFILE_IMAGE -> {
				target.ifPresent(this::takeDownProfileImage);
				close(targetType, targetId, ReportStatus.ACTIONED, adminId);
			}
			case CLEAR_BIO -> {
				target.ifPresent(u -> u.changeBio(null));
				close(targetType, targetId, ReportStatus.ACTIONED, adminId);
			}
			case REMOVE_PROFILE -> {
				// 사진과 자기소개를 한 트랜잭션에서 함께 내린다. 사용자 행은 한 번만 잠근다.
				target.ifPresent(u -> {
					takeDownProfileImage(u);
					u.changeBio(null);
				});
				close(targetType, targetId, ReportStatus.ACTIONED, adminId);
			}
		}
	}

	/** 메시지 행만 잠근다. 지운 메시지도 숨길 수 있다(본문은 지운 뒤에도 남아 있다). */
	private void hideDmMessage(long messageId) {
		DmMessage message = dmMessages.findByIdForUpdate(messageId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		if (message.getStatus() != DmMessageStatus.HIDDEN) {
			message.hide(false);
			publishUpdated(message);
		}
	}

	/** 숨긴 메시지만 되살린다. 숨기지 않은 메시지면 신고만 기각된다. */
	private void restoreDmMessage(long messageId) {
		DmMessage message = dmMessages.findByIdForUpdate(messageId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		if (message.getStatus() != DmMessageStatus.VISIBLE) {
			message.restore();
			publishUpdated(message);
		}
	}

	/** 기각하면 자동 숨김(HIDDEN_PENDING) 메시지는 되살린다. 확정 숨김은 그대로고, 없는 메시지여도 404로 막지 않는다. */
	private void releaseAutoHiddenDmMessage(long messageId) {
		dmMessages.findByIdForUpdate(messageId).filter(m -> m.getStatus() == DmMessageStatus.HIDDEN_PENDING)
				.ifPresent(m -> {
					m.restore();
					publishUpdated(m);
				});
	}

	/** 신고를 닫은 뒤, 보낸 사람이 이미 지운 사진 메시지의 사진을 정리한다. 메시지 → dm_media 순으로만 잠근다. */
	private void cleanupDeletedDmImage(long messageId) {
		dmMessages.findByIdForUpdate(messageId).ifPresent(dmCleanup::dropIfDeletedAndUnreported);
	}

	private void publishUpdated(DmMessage message) {
		events.publishEvent(new DmMessageUpdatedEvent(message.getRoomId(), message.getId()));
	}

	/** 대상마다 가장 이른 신고(created_at, id)를 한 신고자. 신고가 닫힌 뒤에도 같은 사람이 첫 신고자다. */
	private Map<Long, Long> firstReporters(List<Long> dmIds) {
		Map<Long, Long> result = new java.util.HashMap<>();
		if (dmIds.isEmpty()) {
			return result;
		}
		reports.findAllByTargetTypeAndTargetIdInOrderByCreatedAtAscIdAsc(ReportTargetType.DM_MESSAGE, dmIds)
				.forEach(r -> result.putIfAbsent(r.getTargetId(), r.getReporterId()));
		return result;
	}

	/** 탈퇴했거나 없는 사용자면 비어 있다. 신고는 그래도 닫는다. 사용자 행을 먼저 잠근다(탈퇴와 같은 순서). */
	private Optional<User> lockedUser(long userId) {
		return users.findByIdForUpdate(userId).filter(User::isActive);
	}

	/** 신고 처리자로 기록할 운영진 행을 공유 잠금한다. 그새 탈퇴했으면 인증이 필요하다. */
	private void lockAdmin(long adminId) {
		users.findAllByIdForShare(List.of(adminId)).stream().filter(User::isActive).findFirst()
				.orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED));
	}

	/**
	 * 운영진(공유)과 대상 사용자(배타) 행을 id 오름차순으로 잠근다. 자기 자신이 대상이면 배타 잠금 한 번으로 외래키 검사도 덮는다
	 * (공유 잠금 뒤 배타로 올리면 다른 공유 잠금과 교착할 수 있다).
	 */
	private Optional<User> lockAdminAndUser(long adminId, long userId) {
		if (adminId == userId) {
			// 운영진 본인이 대상이면 같은 행이라, 탈퇴했으면 lockAdmin처럼 인증이 필요하다.
			return Optional.of(lockedUser(userId).orElseThrow(() -> new BusinessException(ErrorCode.AUTH_REQUIRED)));
		}
		if (adminId < userId) {
			lockAdmin(adminId);
			return lockedUser(userId);
		}
		Optional<User> locked = lockedUser(userId);
		lockAdmin(adminId);
		return locked;
	}

	/**
	 * 잠근 사용자의 지금 사진을 내린다. 운영진이 내린 사진은 격리만 하고 원본은 남긴다. 사진이 없으면 아무것도 안 한다.
	 * 작업 취소는 벌크 UPDATE지만 영속성 컨텍스트를 비우지 않으므로 그 뒤의 엔티티 변경도 저장된다.
	 */
	private void takeDownProfileImage(User user) {
		Long imageId = user.getProfileImageId();
		if (imageId == null) {
			return;
		}
		user.useProfileImage(null);
		profileImages.findByIdForUpdate(imageId).ifPresent(image -> {
			image.markRemoved();
			scheduler.onProfileImageTakenDown(image);
		});
	}

	/** 잠근 게시물과 그 아래 잠근 댓글. */
	private record LockedComment(Post post, Comment comment) {
	}

	/**
	 * 잠금 순서는 게시물 행 다음 댓글 행이다. 게시물을 잠그려면 post_id가 필요해 엔티티를 올리지 않는 조회로 먼저 찾고,
	 * 댓글 엔티티는 게시물을 잠근 뒤 처음 읽는다(그 전에 올리면 잠금 뒤 재확인이 낡은 값을 본다).
	 * 지운 댓글이나 지운 글의 댓글이면 비어 있다.
	 */
	private Optional<LockedComment> lockComment(long commentId) {
		return comments.findLivePostIdById(commentId)
				.flatMap(postId -> posts.findByIdForUpdate(postId).filter(p -> p.getDeletedAt() == null))
				.flatMap(post -> comments.findByIdForUpdate(commentId).filter(c -> c.getDeletedAt() == null)
						.map(c -> new LockedComment(post, c)));
	}

	private LockedComment lockedComment(long commentId) {
		return lockComment(commentId).orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
	}

	private void hideComment(long commentId) {
		LockedComment locked = lockedComment(commentId);
		if (locked.comment().getStatus() == CommentStatus.HIDDEN) {
			return;
		}
		locked.comment().hide(false);
		counter.recount(locked.post());
	}

	/** 숨긴 댓글만 되살린다. 숨기지 않은 댓글이면 신고만 기각된다. */
	private void restoreComment(long commentId) {
		LockedComment locked = lockedComment(commentId);
		if (locked.comment().isHidden()) {
			locked.comment().restore();
			counter.recount(locked.post());
		}
	}

	/** 기각하면 자동 숨김(HIDDEN_PENDING) 댓글은 되살린다. 확정 숨김은 그대로고, 지운 댓글·글이어도 404로 막지 않는다. */
	private void releaseAutoHiddenComment(long commentId) {
		lockComment(commentId).filter(l -> l.comment().getStatus() == CommentStatus.HIDDEN_PENDING)
				.ifPresent(l -> {
					l.comment().restore();
					counter.recount(l.post());
				});
	}

	/**
	 * 신고를 기각하면 숨길 이유가 없으므로 자동 숨김(HIDDEN_PENDING)된 글은 되살린다. 운영진이 확정한 숨김(HIDDEN)은 그대로 둔다.
	 * 지웠거나 없는 글이어도 신고는 닫아야 하므로 404로 막지 않는다.
	 */
	private void releaseAutoHidden(long postId) {
		posts.findByIdForUpdate(postId)
				.filter(p -> p.getDeletedAt() == null && p.getStatus() == PostStatus.HIDDEN_PENDING)
				.ifPresent(this::restore);
	}

	/** 자동 숨김(HIDDEN_PENDING)이면 격리 작업이 이미 있으니 상태만 확정한다. */
	private void hide(Post post) {
		PostStatus before = post.getStatus();
		if (before == PostStatus.HIDDEN) {
			return;
		}
		post.hide(false);
		if (before != PostStatus.HIDDEN_PENDING) {
			scheduler.onPostHidden(post);
		}
	}

	/** 숨긴 글만 되살린다. 숨기지 않은 글이면 신고만 기각된다. */
	private void restore(Post post) {
		if (isHidden(post)) {
			post.restore();
			scheduler.onPostRestored(post);
		}
	}

	private Post lockedPost(long postId) {
		return posts.findByIdForUpdate(postId)
				.filter(p -> p.getDeletedAt() == null && p.getStatus() != PostStatus.DRAFT
						&& p.getStatus() != PostStatus.FAILED)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
	}

	private void close(ReportTargetType targetType, long targetId, ReportStatus result, long adminId) {
		Instant now = clock.instant();
		reports.findAllByTargetTypeAndTargetIdAndStatus(targetType, targetId, ReportStatus.OPEN)
				.forEach(r -> r.handle(result, adminId, now));
	}

	private ReportTargetResponse postTarget(ReportTargetSummary s, List<Report> targetReports, Post post,
			Map<Long, List<PostMedia>> mediaByPost, Map<Long, User> userById,
			Map<Long, ProfileImageUrls> images, boolean cleanupFailed) {
		if (post == null || post.getDeletedAt() != null) {
			return response(s, targetReports, DELETED, null, List.of(), null, null, null, null, cleanupFailed, null);
		}
		List<PostMedia> media = mediaByPost.getOrDefault(post.getId(), List.of());
		User author = userById.get(post.getAuthorId());
		PostResponse body = mapper.toResponse(post, author == null ? null : author.getNickname(),
				UserAvatars.smallUrl(images, post.getAuthorId()), media, null, false);
		List<String> quarantineUrls = isHidden(post) ? media.stream()
				.filter(m -> m.getStatus() != PostMediaStatus.UPLOADING)
				.map(this::reviewUrl)
				.flatMap(Optional::stream)
				.toList() : List.of();
		return response(s, targetReports, post.getStatus().name(), body, quarantineUrls, null, null, null, null, cleanupFailed, null);
	}

	/**
	 * 숨긴 글의 사진을 운영진이 볼 주소. 사진 상태로는 격리 여부를 알 수 없어(복원 직후 다시 숨긴 PROCESSING 사진도 격리돼 있고,
	 * 숨긴 직후의 READY 사진은 아직 격리 전이다) 저장소를 HEAD로 본다. 격리본이 있으면 격리본 presigned GET, 격리 전이라
	 * 공개본이 있으면 공개 주소, 둘 다 없으면 뺀다. 사진마다 HEAD 1~2번.
	 */
	private Optional<String> reviewUrl(PostMedia media) {
		String key = media.displayKey();
		if (storage.quarantineExists(key)) {
			return Optional.of(storage.presignQuarantineGet(key, QUARANTINE_URL_TTL).toString());
		}
		if (storage.publicExists(key)) {
			return Optional.of(urls.publicUrl(key));
		}
		return Optional.empty();
	}

	private ReportTargetResponse commentTarget(ReportTargetSummary s, List<Report> targetReports, Comment comment,
			Map<Long, Post> postById, Map<Long, List<PostMedia>> mediaByPost, Map<Long, User> userById,
			Map<Long, ProfileImageUrls> images) {
		Post post = comment == null ? null : postById.get(comment.getPostId());
		if (comment == null || comment.getDeletedAt() != null || post == null || post.getDeletedAt() != null) {
			return response(s, targetReports, DELETED, null, List.of(), null, null, null, null, false, null);
		}
		User postAuthor = userById.get(post.getAuthorId());
		PostResponse body = mapper.toResponse(post, postAuthor == null ? null : postAuthor.getNickname(),
				UserAvatars.smallUrl(images, post.getAuthorId()), mediaByPost.getOrDefault(post.getId(), List.of()), null, false);
		User commentAuthor = userById.get(comment.getAuthorId());
		ReportCommentResponse shown = new ReportCommentResponse(comment.getId(), comment.getPostId(),
				new PostAuthorResponse(comment.getAuthorId(), commentAuthor == null ? null : commentAuthor.getNickname(),
						UserAvatars.smallUrl(images, comment.getAuthorId())),
				comment.getBody());
		return response(s, targetReports, comment.getStatus().name(), body, List.of(), shown, null, null, null, false, null);
	}

	private ReportTargetResponse userTarget(ReportTargetSummary s, List<Report> targetReports, User user,
			Map<Long, ProfileImageUrls> images) {
		if (user == null) {
			return response(s, targetReports, DELETED, null, List.of(), null, null, null, null, false, null);
		}
		return response(s, targetReports, user.getStatus().name(), null, List.of(), null, user.getNickname(),
				UserAvatars.smallUrl(images, user.getId()), user.getBio(), false, null);
	}

	private ReportTargetResponse dmTarget(ReportTargetSummary s, List<Report> targetReports, DmMessage message,
			Long firstReporterId) {
		if (message == null || firstReporterId == null) {
			return response(s, targetReports, DELETED, null, List.of(), null, null, null, null, false, null);
		}
		String status = message.isDeleted() ? DELETED : message.getStatus().name();
		return response(s, targetReports, status, null, List.of(), null, null, null, null, false,
				dmContext.of(message, firstReporterId));
	}

	private static ReportTargetResponse response(ReportTargetSummary s, List<Report> targetReports,
			String targetStatus, PostResponse post, List<String> quarantineUrls, ReportCommentResponse comment,
			String userNickname, String userProfileImageUrl, String userBio, boolean cleanupFailed,
			ReportDmMessageResponse dmMessage) {
		Map<ReportReason, Integer> counts = new EnumMap<>(ReportReason.class);
		targetReports.forEach(r -> counts.merge(r.getReason(), 1, Integer::sum));
		Map<String, Integer> reasons = new LinkedHashMap<>();
		counts.forEach((reason, count) -> reasons.put(reason.name(), count));
		List<String> details = targetReports.stream().sorted(Comparator.comparing(Report::getId).reversed())
				.map(Report::getDetail).filter(Objects::nonNull).toList();
		return new ReportTargetResponse(s.targetType().name(), s.targetId(), targetStatus,
				s.reportCount().intValue(), reasons, details, s.lastReportedAt().atOffset(ZoneOffset.UTC), post,
				quarantineUrls, comment, userNickname, userProfileImageUrl, userBio, cleanupFailed, dmMessage);
	}

	private Map<Long, List<Report>> openReports(ReportTargetType type, List<Long> ids) {
		if (ids.isEmpty()) {
			return Map.of();
		}
		return reports.findAllByStatusAndTargetTypeAndTargetIdIn(ReportStatus.OPEN, type, ids).stream()
				.collect(Collectors.groupingBy(Report::getTargetId));
	}

	private static List<Long> idsOf(Page<ReportTargetSummary> summaries, ReportTargetType type) {
		return summaries.getContent().stream().filter(s -> s.targetType() == type).map(ReportTargetSummary::targetId)
				.toList();
	}

	private static boolean isHidden(Post post) {
		return post.getStatus() == PostStatus.HIDDEN || post.getStatus() == PostStatus.HIDDEN_PENDING;
	}
}
