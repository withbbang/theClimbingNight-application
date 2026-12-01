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
import java.time.Instant;
import java.util.List;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "dm_messages")
public class DmMessage extends BaseTimeEntity {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(name = "room_id", nullable = false)
	private Long roomId;

	/** 시스템 메시지는 null. */
	@Column(name = "sender_id")
	private Long senderId;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private DmMessageType type;

	@Column(length = 1000)
	private String body;

	@JdbcTypeCode(SqlTypes.JSON)
	@Column(name = "system_payload")
	private DmSystemPayload systemPayload;

	@Column(name = "media_id")
	private Long mediaId;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private DmMessageStatus status;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "deleted_at")
	private Instant deletedAt;

	@Column(name = "client_message_id", length = 36, columnDefinition = "CHAR(36)")
	private String clientMessageId;

	public static DmMessage text(long roomId, long senderId, String body, String clientMessageId) {
		DmMessage message = new DmMessage();
		message.roomId = roomId;
		message.senderId = senderId;
		message.type = DmMessageType.TEXT;
		message.body = body;
		message.clientMessageId = clientMessageId;
		message.status = DmMessageStatus.VISIBLE;
		return message;
	}

	public static DmMessage image(long roomId, long senderId, long mediaId, String clientMessageId) {
		DmMessage message = new DmMessage();
		message.roomId = roomId;
		message.senderId = senderId;
		message.type = DmMessageType.IMAGE;
		message.mediaId = mediaId;
		message.clientMessageId = clientMessageId;
		message.status = DmMessageStatus.VISIBLE;
		return message;
	}

	public static DmMessage system(long roomId, DmSystemKind kind, Long actorId, List<Long> targetIds, String title) {
		DmMessage message = new DmMessage();
		message.roomId = roomId;
		message.type = DmMessageType.SYSTEM;
		message.systemPayload = new DmSystemPayload(kind, actorId, targetIds, title);
		message.status = DmMessageStatus.VISIBLE;
		return message;
	}

	public void delete(Instant now) {
		this.deletedAt = now;
	}

	public void hide(boolean pending) {
		this.status = pending ? DmMessageStatus.HIDDEN_PENDING : DmMessageStatus.HIDDEN;
	}

	public void restore() {
		this.status = DmMessageStatus.VISIBLE;
	}

	public boolean isDeleted() {
		return deletedAt != null;
	}
}
