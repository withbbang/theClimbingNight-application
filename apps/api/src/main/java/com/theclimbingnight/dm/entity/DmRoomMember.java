package com.theclimbingnight.dm.entity;

import com.theclimbingnight.common.entity.BaseTimeEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 바뀐 컬럼만 UPDATE한다. 보낸 사람의 읽음 표시(markRead)가 동시에 바뀐 muted 같은 다른 컬럼을 낡은 값으로 덮지 않게 한다. */
@DynamicUpdate
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "dm_room_members")
@IdClass(DmRoomMember.Key.class)
public class DmRoomMember extends BaseTimeEntity {

	@Id
	@Column(name = "room_id")
	private Long roomId;

	@Id
	@Column(name = "user_id")
	private Long userId;

	@Column(name = "visible_from_message_id", nullable = false)
	private long visibleFromMessageId;

	@Column(name = "last_read_message_id", nullable = false)
	private long lastReadMessageId;

	@Column(nullable = false)
	private boolean muted;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "left_at")
	private Instant leftAt;

	@Column(name = "left_message_id")
	private Long leftMessageId;

	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "joined_at", nullable = false)
	private Instant joinedAt;

	public static DmRoomMember join(long roomId, long userId, long visibleFrom, Instant now) {
		DmRoomMember member = new DmRoomMember();
		member.roomId = roomId;
		member.userId = userId;
		member.visibleFromMessageId = visibleFrom;
		member.lastReadMessageId = visibleFrom;
		member.joinedAt = now;
		return member;
	}

	public void leave(long lastMessageId, Instant now) {
		this.leftAt = now;
		this.leftMessageId = lastMessageId;
	}

	/** 1:1에서 나갈 때 쓴다. 나가기 전 메시지를 모두 가리고 읽은 곳도 같은 값으로 맞춘다. */
	public void resetVisibleFrom(long value) {
		this.visibleFromMessageId = value;
		this.lastReadMessageId = value;
	}

	/** 단체방에 다시 들어온다. 나가기 전 메시지는 보이지 않는다. */
	public void rejoin(long visibleFrom) {
		this.leftAt = null;
		this.leftMessageId = null;
		this.visibleFromMessageId = visibleFrom;
		this.lastReadMessageId = visibleFrom;
	}

	/** 1:1에서 상대가 새로 보내면 나간 표시만 지운다. */
	public void revive() {
		this.leftAt = null;
		this.leftMessageId = null;
	}

	/** 더 큰 값일 때만 옮긴다. 바뀌었으면 true. */
	public boolean markRead(long id) {
		if (id <= lastReadMessageId) {
			return false;
		}
		this.lastReadMessageId = id;
		return true;
	}

	public void mute(boolean muted) {
		this.muted = muted;
	}

	public boolean isActive() {
		return leftAt == null;
	}

	@Getter
	@NoArgsConstructor
	@EqualsAndHashCode
	public static class Key implements Serializable {
		private Long roomId;
		private Long userId;
	}
}
