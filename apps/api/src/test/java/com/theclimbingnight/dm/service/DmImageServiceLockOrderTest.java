package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.dm.dto.DmImageStartRequest;
import com.theclimbingnight.dm.dto.DmImageStatusResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.media.job.MediaJobScheduler;
import com.theclimbingnight.media.storage.MediaStorage;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.OptionalLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.test.util.ReflectionTestUtils;

/** 실제 DB로 재현하기 어려운 잠금 앞뒤 순서와 잠금 뒤 재확인 분기를 Mockito로 확인한다. */
class DmImageServiceLockOrderTest {

	private static final long ME = 1L;
	private static final long ROOM = 10L;
	private static final long MEDIA = 100L;
	private static final long SIZE = 1_000L;
	private static final String KEY = "uploads/abc.jpg";

	private final DmMediaRepository medias = mock(DmMediaRepository.class);
	private final DmMessageRepository messages = mock(DmMessageRepository.class);
	private final DmAccess access = mock(DmAccess.class);
	private final DmSendGuard guard = mock(DmSendGuard.class);
	private final DmRateLimiter rateLimiter = mock(DmRateLimiter.class);
	private final MediaStorage storage = mock(MediaStorage.class);
	private final MediaJobScheduler scheduler = mock(MediaJobScheduler.class);
	private DmImageService service;

	@BeforeEach
	void setUp() {
		service = new DmImageService(medias, messages, mock(DmRoomMemberRepository.class), access, guard,
				rateLimiter, mock(DmImageUrls.class), storage, scheduler, new SecureRandom(),
				Clock.fixed(Instant.parse("2026-12-01T03:00:00Z"), ZoneOffset.UTC));
	}

	private static DmMediaRepository.Upload upload(DmMediaStatus status) {
		DmMediaRepository.Upload upload = mock(DmMediaRepository.Upload.class);
		given(upload.getRoomId()).willReturn(ROOM);
		given(upload.getUploaderId()).willReturn(ME);
		given(upload.getStatus()).willReturn(status);
		given(upload.getUploadKey()).willReturn(KEY);
		given(upload.getByteSize()).willReturn(SIZE);
		return upload;
	}

	private static DmMedia media() {
		DmMedia media = DmMedia.start(ROOM, ME, "cid", KEY, "dm/abc/l.webp", "dm/abc/s.webp", SIZE);
		ReflectionTestUtils.setField(media, "id", MEDIA);
		return media;
	}

	@Test
	void complete는_사진_행을_잠그기_전에_올라간_크기를_확인한다() {
		// given
		DmMedia media = media();
		DmMediaRepository.Upload upload = upload(DmMediaStatus.UPLOADING);
		given(medias.findUploadById(MEDIA)).willReturn(Optional.of(upload));
		given(storage.uploadedSize(KEY)).willReturn(OptionalLong.of(SIZE));
		given(medias.findByIdForUpdate(MEDIA)).willReturn(Optional.of(media));

		// when
		DmImageStatusResponse response = service.complete(ME, MEDIA);

		// then
		assertThat(response.status()).isEqualTo("PROCESSING");
		InOrder order = inOrder(medias, storage, scheduler);
		order.verify(medias).findUploadById(MEDIA);
		order.verify(storage).uploadedSize(KEY);
		order.verify(medias).findByIdForUpdate(MEDIA);
		order.verify(scheduler).enqueueDmProcess(media);
	}

	@Test
	void complete는_크기_확인_뒤_잠근_행이_UPLOADING이_아니면_작업을_넣지_않는다() {
		// given: 크기를 보는 사이 정리 작업이 사진을 버렸다
		DmMedia media = media();
		media.markRemoved();
		DmMediaRepository.Upload upload = upload(DmMediaStatus.UPLOADING);
		given(medias.findUploadById(MEDIA)).willReturn(Optional.of(upload));
		given(storage.uploadedSize(KEY)).willReturn(OptionalLong.of(SIZE));
		given(medias.findByIdForUpdate(MEDIA)).willReturn(Optional.of(media));

		// when
		DmImageStatusResponse response = service.complete(ME, MEDIA);

		// then
		assertThat(response.status()).isEqualTo("REMOVED");
		verify(scheduler, never()).enqueueDmProcess(any());
	}

	@Test
	void complete는_크기가_다르면_행을_잠그지_않고_409다() {
		// given
		DmMediaRepository.Upload upload = upload(DmMediaStatus.UPLOADING);
		given(medias.findUploadById(MEDIA)).willReturn(Optional.of(upload));
		given(storage.uploadedSize(KEY)).willReturn(OptionalLong.of(SIZE - 1));

		// when / then
		assertThatThrownBy(() -> service.complete(ME, MEDIA)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DM_IMAGE_UPLOAD_INCOMPLETE));
		verify(medias, never()).findByIdForUpdate(anyLong());
	}

	@Test
	void start에서_잠근_뒤에_같은_값의_글이_보이면_400이고_사진을_만들지_않는다() {
		// given: 잠그기 전 확인은 비어 있었는데 그 사이 다른 방 글 보내기가 같은 clientMessageId로 커밋했다
		given(medias.findByUploaderIdAndClientMessageId(ME, "cid")).willReturn(Optional.empty());
		given(messages.findBySenderIdAndClientMessageId(ME, "cid")).willReturn(Optional.empty())
				.willReturn(Optional.of(DmMessage.text(ROOM + 1, ME, "글", "cid")));
		given(guard.lock(ME, ROOM)).willReturn(new DmSendGuard.Locked(null, null, null));

		// when / then
		assertThatThrownBy(() -> service.start(ME, ROOM, new DmImageStartRequest("cid", "image/jpeg", SIZE)))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED));
		InOrder order = inOrder(guard, messages);
		order.verify(guard).lock(ME, ROOM);
		order.verify(messages).findBySenderIdAndClientMessageId(ME, "cid");
		verify(guard, never()).requireReachable(anyLong(), any());
		verify(medias, never()).save(any());
	}
}
