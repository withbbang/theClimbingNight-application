package com.theclimbingnight.dm.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ConstraintViolations;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmImageResponse;
import com.theclimbingnight.dm.dto.DmImageStartRequest;
import com.theclimbingnight.dm.dto.DmImageStatusResponse;
import com.theclimbingnight.dm.dto.DmImageUploadResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmMessageStatus;
import com.theclimbingnight.dm.entity.DmMessageType;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.media.storage.PresignedUpload;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.Optional;
import java.util.OptionalLong;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * DM 사진 올리기: 시작(PUT 주소) → 완료(크기 확인 후 처리 작업) → 상태 조회.
 * 시작 잠금 순서: 사용자 행(공유) → 방 행 → 사진 행. 완료는 R2 크기 확인 뒤 사진 행만 잠근다.
 */
@Service
@Transactional(readOnly = true)
public class DmImageService {

	static final Duration UPLOAD_TTL = Duration.ofMinutes(15);
	static final Duration DAILY_WINDOW = Duration.ofHours(24);
	static final int DAILY_LIMIT = 200;
	private static final String JPEG = "image/jpeg";
	private static final int KEY_BYTES = 16;

	private final DmMediaRepository medias;
	private final DmMessageRepository messages;
	private final DmRoomMemberRepository members;
	private final DmAccess access;
	private final DmSendGuard guard;
	private final DmRateLimiter rateLimiter;
	private final DmImageUrls imageUrls;
	private final MediaStorage storage;
	private final MediaJobScheduler scheduler;
	private final SecureRandom random;
	private final Clock clock;

	public DmImageService(DmMediaRepository medias, DmMessageRepository messages, DmRoomMemberRepository members,
			DmAccess access, DmSendGuard guard, DmRateLimiter rateLimiter, DmImageUrls imageUrls, MediaStorage storage,
			MediaJobScheduler scheduler, SecureRandom random, Clock clock) {
		this.medias = medias;
		this.messages = messages;
		this.members = members;
		this.access = access;
		this.guard = guard;
		this.rateLimiter = rateLimiter;
		this.imageUrls = imageUrls;
		this.storage = storage;
		this.scheduler = scheduler;
		this.random = random;
		this.clock = clock;
	}

	/**
	 * 사진 한 장을 올리기 시작한다. 같은 clientMessageId로 다시 시작하면 처음 행을 돌려준다(제한기도 거치지 않는다).
	 * UPLOADING이면 같은 키로 새 PUT 주소를 준다.
	 */
	@Transactional
	public DmImageUploadResponse start(long me, long roomId, DmImageStartRequest request) {
		String clientMessageId = request.clientMessageId();
		Optional<DmMedia> existing = medias.findByUploaderIdAndClientMessageId(me, clientMessageId);
		if (existing.isPresent()) {
			return replay(existing.get(), me, roomId);
		}
		if (messages.findBySenderIdAndClientMessageId(me, clientMessageId).isPresent()) {
			throw DmSendGuard.clientIdReused();
		}
		rateLimiter.acquire(me);
		if (medias.countByUploaderIdAndCreatedAtAfter(me, clock.instant().minus(DAILY_WINDOW)) >= DAILY_LIMIT) {
			throw new BusinessException(ErrorCode.DM_RATE_LIMITED);
		}
		DmSendGuard.Locked locked = guard.lock(me, roomId);
		existing = medias.findByUploaderIdAndClientMessageId(me, clientMessageId);
		if (existing.isPresent()) {
			return replay(existing.get(), me, roomId);
		}
		if (messages.findBySenderIdAndClientMessageId(me, clientMessageId).isPresent()) {
			throw DmSendGuard.clientIdReused();
		}
		guard.requireReachable(me, locked);
		String hex = randomHex();
		DmMedia media;
		try {
			media = medias.save(DmMedia.start(roomId, me, clientMessageId, "uploads/" + hex + ".jpg",
					"dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", request.byteSize()));
		} catch (DataIntegrityViolationException e) {
			if (ConstraintViolations.violated(e).contains("uk_dm_media_uploader_client")) {
				// 같은 방의 동시 시작은 방 잠금과 재확인이 막는다. 여기까지 오는 건 같은 ID를 다른 방에 쓴 경우다.
				throw DmSendGuard.clientIdReused();
			}
			throw e;
		}
		return uploadResponse(media);
	}

	/**
	 * 올린 사람만, 지금도 방의 활성 멤버일 때만. 크기가 맞으면 PROCESSING으로 바꾸고 처리 작업을 넣는다.
	 * R2 크기 확인은 사진 행을 잠그기 전에 한다(잠금을 쥔 채 외부 호출을 기다리지 않게). 잠근 뒤 상태를 다시 본다.
	 */
	@Transactional
	public DmImageStatusResponse complete(long me, long mediaId) {
		DmMediaRepository.Upload upload = medias.findUploadById(mediaId).filter(u -> u.getUploaderId() == me)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		access.activeMember(upload.getRoomId(), me);
		if (upload.getStatus() == DmMediaStatus.UPLOADING) {
			OptionalLong uploaded = storage.uploadedSize(upload.getUploadKey());
			if (uploaded.isEmpty() || uploaded.getAsLong() != upload.getByteSize()) {
				throw new BusinessException(ErrorCode.DM_IMAGE_UPLOAD_INCOMPLETE);
			}
		}
		DmMedia media = medias.findByIdForUpdate(mediaId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		if (media.getStatus() != DmMediaStatus.UPLOADING) {
			return toStatus(media);
		}
		media.markProcessing();
		scheduler.enqueueDmProcess(media);
		return toStatus(media);
	}

	/**
	 * 올린 사람은 언제나 본다. 다른 사람은 메시지가 있고, 자기에게 보이며(활성 멤버·초대 뒤 메시지),
	 * VISIBLE이고 지우지 않았을 때만. 아니면 존재를 숨기려고 404.
	 */
	public DmImageStatusResponse status(long me, long mediaId) {
		DmMedia media = medias.findById(mediaId)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		DmMessage message = messageOf(media);
		if (media.getUploaderId() != me && !visibleToMember(media, message, me)) {
			throw new BusinessException(ErrorCode.COMMON_NOT_FOUND);
		}
		return toStatus(media, message);
	}

	private DmImageUploadResponse replay(DmMedia media, long me, long roomId) {
		if (media.getRoomId() != roomId) {
			throw DmSendGuard.clientIdReused();
		}
		access.activeMember(roomId, me);
		return uploadResponse(media);
	}

	private DmImageUploadResponse uploadResponse(DmMedia media) {
		if (media.getStatus() != DmMediaStatus.UPLOADING) {
			return new DmImageUploadResponse(media.getId(), media.getStatus().name(), null, null, null);
		}
		PresignedUpload upload = storage.presignUpload(media.getUploadKey(), JPEG, media.getByteSize(), UPLOAD_TTL);
		return new DmImageUploadResponse(media.getId(), media.getStatus().name(), upload.url(), upload.headers(),
				upload.expiresAt().atOffset(ZoneOffset.UTC));
	}

	private boolean visibleToMember(DmMedia media, DmMessage message, long me) {
		if (!isShown(message)) {
			return false;
		}
		return members.findByRoomIdAndUserId(media.getRoomId(), me).filter(DmRoomMember::isActive)
				.filter(m -> m.getVisibleFromMessageId() < message.getId()).isPresent();
	}

	private static boolean isShown(DmMessage message) {
		return message != null && message.getStatus() == DmMessageStatus.VISIBLE && !message.isDeleted();
	}

	private DmMessage messageOf(DmMedia media) {
		return media.getMessageId() == null ? null : messages.findById(media.getMessageId()).orElse(null);
	}

	private DmImageStatusResponse toStatus(DmMedia media) {
		return toStatus(media, messageOf(media));
	}

	/** 주소는 메시지 목록과 같은 조건(IMAGE·VISIBLE·지우지 않음·READY)일 때만 준다. */
	private DmImageStatusResponse toStatus(DmMedia media, DmMessage message) {
		DmImageResponse image = null;
		if (isShown(message) && message.getType() == DmMessageType.IMAGE
				&& media.getStatus() == DmMediaStatus.READY) {
			image = imageUrls.of(media, DmImageUrls.MEMBER_TTL).orElse(null);
		}
		return new DmImageStatusResponse(media.getId(), media.getStatus().name(), media.getMessageId(), image);
	}

	private String randomHex() {
		byte[] bytes = new byte[KEY_BYTES];
		random.nextBytes(bytes);
		return HexFormat.of().formatHex(bytes);
	}
}
