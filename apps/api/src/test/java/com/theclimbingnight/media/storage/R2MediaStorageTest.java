package com.theclimbingnight.media.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import org.mockito.ArgumentCaptor;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.media.MediaConfig;
import com.theclimbingnight.media.MediaProperties;

class R2MediaStorageTest {

	private final MediaProperties properties = new MediaProperties(true, "acc", "AKIAEXAMPLE", "secret-example",
			"media-in", "media-pub", "https://media.x", null);

	/** presigner는 서명만 계산하고 네트워크를 쓰지 않는다. S3Client는 이 테스트에서 호출하지 않는다. */
	private R2MediaStorage storage() {
		return new R2MediaStorage(MediaConfig.s3Client(properties), MediaConfig.s3Presigner(properties),
				"media-in", "media-pub");
	}

	@Test
	void presign_URL은_비공개_버킷과_키_만료_서명_길이를_담는다() {
		Instant before = Instant.now();
		PresignedUpload upload = storage().presignUpload("uploads/abc.jpg", "image/jpeg", 12345L,
				Duration.ofMinutes(15));

		assertThat(upload.url())
				.startsWith("https://acc.r2.cloudflarestorage.com/media-in/uploads/abc.jpg?")
				.contains("X-Amz-Expires=900")
				.contains("X-Amz-Signature=");
		assertThat(upload.url()).containsIgnoringCase("content-length");
		assertThat(upload.headers()).containsEntry("Content-Type", "image/jpeg")
				.containsEntry("Content-Length", "12345")
				.doesNotContainKey("Host");
		assertThat(upload.expiresAt()).isBetween(before.plus(Duration.ofMinutes(14)), before.plus(Duration.ofMinutes(16)));
	}

	@Test
	void 격리본_조회_URL은_quarantine_접두사_키를_가리킨다() {
		var uri = storage().presignQuarantineGet("p/u/d.webp", Duration.ofMinutes(5));

		assertThat(uri.toString())
				.startsWith("https://acc.r2.cloudflarestorage.com/media-in/quarantine/p/u/d.webp?")
				.contains("X-Amz-Expires=300");
	}

	@Test
	void 비공개_조회_URL은_incoming_버킷의_주어진_키와_만료를_담는다() {
		var uri = storage().presignPrivateGet("dm/abc/l.webp", Duration.ofHours(1));

		assertThat(uri.toString())
				.startsWith("https://acc.r2.cloudflarestorage.com/media-in/dm/abc/l.webp?")
				.contains("X-Amz-Expires=3600");
	}

	@Test
	void putPrivate는_incoming_버킷에_private_캐시_헤더로_올린다(@org.junit.jupiter.api.io.TempDir java.nio.file.Path dir)
			throws Exception {
		S3Client s3 = mock(S3Client.class);
		R2MediaStorage storage = new R2MediaStorage(s3, MediaConfig.s3Presigner(properties), "media-in", "media-pub");
		java.nio.file.Path file = java.nio.file.Files.write(dir.resolve("l.webp"), new byte[] {1});

		storage.putPrivate("dm/abc/l.webp", file, "image/webp");

		ArgumentCaptor<PutObjectRequest> request = ArgumentCaptor.forClass(PutObjectRequest.class);
		verify(s3).putObject(request.capture(), any(RequestBody.class));
		assertThat(request.getValue().bucket()).isEqualTo("media-in");
		assertThat(request.getValue().key()).isEqualTo("dm/abc/l.webp");
		assertThat(request.getValue().contentType()).isEqualTo("image/webp");
		assertThat(request.getValue().cacheControl()).isEqualTo("private, max-age=31536000, immutable");
	}

	@Test
	void deletePrivate는_incoming_버킷에서_지운다() {
		S3Client s3 = mock(S3Client.class);
		R2MediaStorage storage = new R2MediaStorage(s3, MediaConfig.s3Presigner(properties), "media-in", "media-pub");

		storage.deletePrivate("dm/abc/l.webp");

		ArgumentCaptor<DeleteObjectRequest> request = ArgumentCaptor.forClass(DeleteObjectRequest.class);
		verify(s3).deleteObject(request.capture());
		assertThat(request.getValue().bucket()).isEqualTo("media-in");
		assertThat(request.getValue().key()).isEqualTo("dm/abc/l.webp");
	}

	@Test
	void 비활성_저장소는_모든_호출이_MEDIA_UNAVAILABLE이다() {
		DisabledMediaStorage disabled = new DisabledMediaStorage();

		assertThatThrownBy(() -> disabled.presignUpload("k", "image/jpeg", 1, Duration.ofMinutes(1)))
				.isInstanceOfSatisfying(BusinessException.class,
						e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.MEDIA_UNAVAILABLE));
		assertThatThrownBy(() -> disabled.deletePublic("k")).isInstanceOf(BusinessException.class);
		assertThatThrownBy(() -> disabled.uploadedSize("k")).isInstanceOf(BusinessException.class);
		assertThatThrownBy(() -> disabled.putPrivate("k", java.nio.file.Path.of("f"), "image/webp"))
				.isInstanceOf(BusinessException.class);
		assertThatThrownBy(() -> disabled.deletePrivate("k")).isInstanceOf(BusinessException.class);
		assertThatThrownBy(() -> disabled.presignPrivateGet("k", Duration.ofMinutes(1)))
				.isInstanceOf(BusinessException.class);
	}
}
