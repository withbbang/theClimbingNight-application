package com.theclimbingnight.dm.entity;

import com.theclimbingnight.common.entity.BaseTimeEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** DM 사진 한 장. 결과 키는 시작할 때 정해 두어 재시도가 같은 키에 다시 쓴다. 모두 비공개 버킷에 있다. */
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "dm_media")
public class DmMedia extends BaseTimeEntity {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(name = "room_id", nullable = false)
	private Long roomId;

	@Column(name = "uploader_id", nullable = false)
	private Long uploaderId;

	@Column(name = "client_message_id", nullable = false, length = 36, columnDefinition = "CHAR(36)")
	private String clientMessageId;

	/** 게시기가 메시지를 만들면 채운다. */
	@Column(name = "message_id")
	private Long messageId;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private DmMediaStatus status;

	@Column(name = "upload_key", nullable = false, length = 128)
	private String uploadKey;

	@Column(name = "large_key", nullable = false, length = 128)
	private String largeKey;

	@Column(name = "small_key", nullable = false, length = 128)
	private String smallKey;

	@Column(name = "original_path", length = 255)
	private String originalPath;

	@Column(name = "byte_size", nullable = false)
	private long byteSize;

	private Integer width;

	private Integer height;

	@Column(name = "failure_notified", nullable = false)
	private boolean failureNotified;

	public static DmMedia start(long roomId, long uploaderId, String clientMessageId, String uploadKey,
			String largeKey, String smallKey, long byteSize) {
		DmMedia media = new DmMedia();
		media.roomId = roomId;
		media.uploaderId = uploaderId;
		media.clientMessageId = clientMessageId;
		media.status = DmMediaStatus.UPLOADING;
		media.uploadKey = uploadKey;
		media.largeKey = largeKey;
		media.smallKey = smallKey;
		media.byteSize = byteSize;
		return media;
	}

	public void markProcessing() {
		this.status = DmMediaStatus.PROCESSING;
	}

	public void markReady(int width, int height) {
		this.status = DmMediaStatus.READY;
		this.width = width;
		this.height = height;
	}

	public void markFailed() {
		this.status = DmMediaStatus.FAILED;
	}

	public void markRemoved() {
		this.status = DmMediaStatus.REMOVED;
	}

	public void markFailureNotified() {
		this.failureNotified = true;
	}

	public void attachMessage(long messageId) {
		this.messageId = messageId;
	}

	public void recordOriginal(String originalPath) {
		this.originalPath = originalPath;
	}

	public void clearOriginal() {
		this.originalPath = null;
	}
}
