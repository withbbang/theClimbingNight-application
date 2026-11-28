package com.theclimbingnight.feed.entity;

import com.theclimbingnight.common.entity.BaseTimeEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.List;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "post_media")
public class PostMedia extends BaseTimeEntity {

	public static final String DISPLAY_SUFFIX = "/d.webp";
	public static final String THUMB_SUFFIX = "/t.webp";
	public static final String VIDEO_SUFFIX = "/v.mp4";

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(name = "post_id", nullable = false)
	private Long postId;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private MediaType type;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private PostMediaStatus status;

	@Column(name = "sort_order", nullable = false)
	private int sortOrder;

	@Column(name = "upload_key", nullable = false, length = 128)
	private String uploadKey;

	@Column(name = "original_path", length = 128)
	private String originalPath;

	/** 공개 사본 폴더 `p/{uuid}`. 표시 키는 여기에 접미사를 붙인다. */
	@Column(name = "public_key", length = 128)
	private String publicKey;

	private Integer width;

	private Integer height;

	@Column(name = "byte_size")
	private Long byteSize;

	@Column(name = "duration_ms")
	private Integer durationMs;

	public static PostMedia image(long postId, int sortOrder, String uploadKey, String publicKey) {
		PostMedia media = new PostMedia();
		media.postId = postId;
		media.type = MediaType.IMAGE;
		media.status = PostMediaStatus.UPLOADING;
		media.sortOrder = sortOrder;
		media.uploadKey = uploadKey;
		media.publicKey = publicKey;
		return media;
	}

	public static PostMedia video(long postId, int sortOrder, String uploadKey, String publicKey) {
		PostMedia media = image(postId, sortOrder, uploadKey, publicKey);
		media.type = MediaType.VIDEO;
		return media;
	}

	/** 업로드 전에 앱이 알린 크기. 게시할 때 실제 업로드 크기와 맞춰 본다. */
	public void declare(int width, int height, long byteSize, Integer durationMs) {
		this.width = width;
		this.height = height;
		this.byteSize = byteSize;
		this.durationMs = durationMs;
	}

	public String videoKey() {
		return publicKey + VIDEO_SUFFIX;
	}

	/** 공개 폴더에 올라가는 모든 키. 영상이면 변환본 mp4가 맨 앞이다. */
	public List<String> publicKeys() {
		return publicKeysAt(publicKey);
	}

	/** 공개 폴더를 folder로 옮겼을 때의 키({@link #publicKeys()}와 같은 순서). 복원은 시도마다 새 폴더를 쓴다. */
	public List<String> publicKeysAt(String folder) {
		return type == MediaType.VIDEO ? List.of(folder + VIDEO_SUFFIX, folder + DISPLAY_SUFFIX, folder + THUMB_SUFFIX)
				: List.of(folder + DISPLAY_SUFFIX, folder + THUMB_SUFFIX);
	}

	public boolean isVideo() {
		return type == MediaType.VIDEO;
	}

	public String displayKey() {
		return publicKey + DISPLAY_SUFFIX;
	}

	public String thumbKey() {
		return publicKey + THUMB_SUFFIX;
	}

	public void markProcessing() {
		this.status = PostMediaStatus.PROCESSING;
	}

	public void markReady(String originalPath, int width, int height, long byteSize, Integer durationMs) {
		this.status = PostMediaStatus.READY;
		this.originalPath = originalPath;
		this.width = width;
		this.height = height;
		this.byteSize = byteSize;
		this.durationMs = durationMs;
	}

	public void markFailed() {
		this.status = PostMediaStatus.FAILED;
	}

	/** 변환 전에 NAS 원본 위치를 남긴다. 처리 중에 숨겨져도 복원할 때 원본으로 다시 변환할 수 있다. */
	public void recordOriginal(String originalPath) {
		this.originalPath = originalPath;
	}

	/** 복원할 때 예전 공개 URL이 되살아나지 않게 새 폴더로 옮긴다. */
	public void movePublicKey(String publicKey) {
		this.publicKey = publicKey;
	}

	/** 격리본을 새 폴더로 되돌렸다. 크기·원본 위치는 처음 처리할 때 기록한 그대로다. */
	public void markRestored(String publicKey) {
		this.publicKey = publicKey;
		this.status = PostMediaStatus.READY;
	}

	public void clearOriginal() {
		this.originalPath = null;
	}
}
