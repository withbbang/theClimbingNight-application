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
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "dm_rooms")
public class DmRoom extends BaseTimeEntity {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 16)
	private DmRoomType type;

	@Column(length = 30)
	private String title;

	@Column(name = "direct_key", length = 41)
	private String directKey;

	@Column(name = "last_message_id")
	private Long lastMessageId;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "last_message_at")
	private Instant lastMessageAt;

	@Column(name = "created_by", nullable = false)
	private Long createdBy;

	/** 1:1 방. directKey는 "작은ID:큰ID". */
	public static DmRoom direct(long a, long b, long createdBy) {
		DmRoom room = new DmRoom();
		room.type = DmRoomType.DIRECT;
		room.directKey = Math.min(a, b) + ":" + Math.max(a, b);
		room.createdBy = createdBy;
		return room;
	}

	public static DmRoom group(String title, long createdBy) {
		DmRoom room = new DmRoom();
		room.type = DmRoomType.GROUP;
		room.title = title;
		room.createdBy = createdBy;
		return room;
	}

	public void recordMessage(long messageId, Instant at) {
		this.lastMessageId = messageId;
		this.lastMessageAt = at;
	}

	public void rename(String title) {
		this.title = title;
	}
}
