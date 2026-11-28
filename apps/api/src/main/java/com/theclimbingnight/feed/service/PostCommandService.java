package com.theclimbingnight.feed.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.feed.dto.PostCreateRequest;
import com.theclimbingnight.feed.dto.PostDraftResponse;
import com.theclimbingnight.feed.dto.PostMediaSpec;
import com.theclimbingnight.feed.dto.PostResponse;
import com.theclimbingnight.feed.dto.PostUploadResponse;
import com.theclimbingnight.feed.entity.MediaType;
import com.theclimbingnight.feed.entity.Post;
import com.theclimbingnight.feed.entity.PostMedia;
import com.theclimbingnight.feed.entity.PostStatus;
import com.theclimbingnight.feed.repository.PostLikeRepository;
import com.theclimbingnight.feed.repository.PostMediaRepository;
import com.theclimbingnight.feed.repository.PostRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.media.storage.PresignedUpload;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.OptionalLong;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class PostCommandService {

	static final Duration UPLOAD_TTL = Duration.ofMinutes(15);
	static final Duration VIDEO_UPLOAD_TTL = Duration.ofMinutes(60);
	static final int VIDEO_DAILY_LIMIT = 10;
	private static final Duration VIDEO_DAILY_WINDOW = Duration.ofHours(24);
	private static final int KEY_BYTES = 16;

	private final PostRepository posts;
	private final PostMediaRepository mediaRepository;
	private final UserRepository users;
	private final MediaStorage storage;
	private final MediaJobScheduler scheduler;
	private final PostResponseMapper mapper;
	private final PostLikeRepository likes;
	private final UserAvatars avatars;
	private final SecureRandom random;
	private final Clock clock;

	public PostCommandService(PostRepository posts, PostMediaRepository mediaRepository, UserRepository users,
			MediaStorage storage, MediaJobScheduler scheduler, PostResponseMapper mapper, PostLikeRepository likes,
			UserAvatars avatars, SecureRandom random, Clock clock) {
		this.posts = posts;
		this.mediaRepository = mediaRepository;
		this.users = users;
		this.storage = storage;
		this.scheduler = scheduler;
		this.mapper = mapper;
		this.likes = likes;
		this.avatars = avatars;
		this.random = random;
		this.clock = clock;
	}

	/** 초안과 사진 행을 만들고 사진마다 업로드 주소를 준다. 저장소가 꺼져 있으면 전부 되돌린다. */
	@Transactional
	public PostDraftResponse createDraft(long userId, PostCreateRequest request) {
		checkVideoDailyLimit(userId, request.videoCount());
		Post post = posts.save(Post.draft(userId));
		List<PostMediaSpec> specs = request.media();
		List<PostMedia> media = new ArrayList<>();
		for (int i = 0; i < specs.size(); i++) {
			PostMediaSpec spec = specs.get(i);
			PostMedia m = spec.isVideo()
					? PostMedia.video(post.getId(), i, "uploads/" + randomHex() + ".mp4", "p/" + randomHex())
					: PostMedia.image(post.getId(), i, "uploads/" + randomHex() + ".jpg", "p/" + randomHex());
			m.declare(spec.width(), spec.height(), spec.byteSize(), spec.durationMs());
			media.add(m);
		}
		mediaRepository.saveAll(media);
		List<PostUploadResponse> uploads = new ArrayList<>();
		for (PostMedia m : media) {
			boolean video = m.getType() == MediaType.VIDEO;
			PresignedUpload upload = storage.presignUpload(m.getUploadKey(),
					video ? PostMediaSpec.VIDEO_TYPE : PostMediaSpec.IMAGE_TYPE, m.getByteSize(),
					video ? VIDEO_UPLOAD_TTL : UPLOAD_TTL);
			uploads.add(new PostUploadResponse(m.getId(), upload.url(), upload.headers(),
					upload.expiresAt().atOffset(ZoneOffset.UTC)));
		}
		return new PostDraftResponse(post.getId(), uploads);
	}

	/** 행을 잠근 뒤 상태를 봐서, 같은 글의 동시 게시가 와도 하나만 통과한다. */
	@Transactional
	public PostResponse publish(long userId, long postId, String body) {
		// 잠금 순서는 사용자 → 글. 같은 사용자의 동시 게시가 하루 상한을 함께 넘지 못하게 한다.
		users.findByIdForUpdate(userId);
		Post post = visibleToAuthor(posts.findByIdForUpdate(postId).orElse(null), userId);
		if (post.getStatus() != PostStatus.DRAFT) {
			throw new BusinessException(ErrorCode.POST_NOT_DRAFT);
		}
		List<PostMedia> media = mediaRepository.findAllByPostIdOrderBySortOrder(postId);
		checkVideoDailyLimit(userId, media.stream().filter(m -> m.getType() == MediaType.VIDEO).count());
		for (PostMedia m : media) {
			OptionalLong uploaded = storage.uploadedSize(m.getUploadKey());
			if (uploaded.isEmpty() || m.getByteSize() == null || uploaded.getAsLong() != m.getByteSize()) {
				throw new BusinessException(ErrorCode.POST_UPLOAD_INCOMPLETE);
			}
		}
		post.publish(body == null ? "" : body, clock.instant());
		media.forEach(PostMedia::markProcessing);
		scheduler.enqueueProcess(media);
		return toResponse(post, media, userId);
	}

	/** 행을 잠근 뒤 상태를 봐서, 동시에 숨김·복원이 와도 오래된 상태로 고치지 않는다. */
	@Transactional
	public PostResponse update(long userId, long postId, String body) {
		Post post = visibleToAuthor(posts.findByIdForUpdate(postId).orElse(null), userId);
		if (post.getStatus() == PostStatus.HIDDEN_PENDING || post.getStatus() == PostStatus.HIDDEN) {
			throw new BusinessException(ErrorCode.POST_NOT_EDITABLE);
		}
		post.editBody(body == null ? "" : body);
		return toResponse(post, mediaRepository.findAllByPostIdOrderBySortOrder(postId), userId);
	}

	/** 작성자나 ADMIN이 지운다. 남의 글은 존재 여부를 흘리지 않으려고 404다. */
	@Transactional
	public void delete(long userId, Role role, long postId) {
		Post post = posts.findByIdForUpdate(postId).orElse(null);
		if (post == null || post.getDeletedAt() != null || (post.getAuthorId() != userId && role != Role.ADMIN)) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
		post.softDelete(clock.instant());
		scheduler.onPostRemoved(post);
	}

	private void checkVideoDailyLimit(long userId, long videos) {
		if (videos == 0) {
			return;
		}
		long recent = mediaRepository.countRecentPublishedVideos(userId, clock.instant().minus(VIDEO_DAILY_WINDOW));
		if (recent + videos > VIDEO_DAILY_LIMIT) {
			throw new BusinessException(ErrorCode.POST_VIDEO_DAILY_LIMIT);
		}
	}

	private Post visibleToAuthor(Post post, long userId) {
		if (post == null || post.getDeletedAt() != null || post.getAuthorId() != userId) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
		return post;
	}

	private PostResponse toResponse(Post post, List<PostMedia> media, long viewerId) {
		String nickname = users.findById(post.getAuthorId()).map(User::getNickname).orElse("");
		String imageUrl = UserAvatars.smallUrl(avatars.of(List.of(post.getAuthorId())), post.getAuthorId());
		return mapper.toResponse(post, nickname, imageUrl, media, viewerId,
				likes.existsByPostIdAndUserId(post.getId(), viewerId));
	}

	private String randomHex() {
		byte[] bytes = new byte[KEY_BYTES];
		random.nextBytes(bytes);
		return HexFormat.of().formatHex(bytes);
	}
}
