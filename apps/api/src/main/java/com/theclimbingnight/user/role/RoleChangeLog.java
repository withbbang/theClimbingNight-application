package com.theclimbingnight.user.role;

import com.theclimbingnight.user.entity.Role;
import jakarta.persistence.Column;
import jakarta.persistence.EntityListeners;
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
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/** 운영진이 바꾼 등급 기록. 시각은 JpaAuditingConfig의 Clock이 채운다. */
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@EntityListeners(AuditingEntityListener.class)
@Table(name = "role_change_logs")
public class RoleChangeLog {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(name = "actor_user_id", nullable = false)
	private long actorUserId;

	@Column(name = "target_user_id", nullable = false)
	private long targetUserId;

	@Enumerated(EnumType.STRING)
	@Column(name = "from_role", nullable = false, length = 16)
	private Role fromRole;

	@Enumerated(EnumType.STRING)
	@Column(name = "to_role", nullable = false, length = 16)
	private Role toRole;

	@CreatedDate
	@JdbcTypeCode(SqlTypes.TIMESTAMP)
	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	public static RoleChangeLog of(long actorId, long targetId, Role from, Role to) {
		RoleChangeLog log = new RoleChangeLog();
		log.actorUserId = actorId;
		log.targetUserId = targetId;
		log.fromRole = from;
		log.toRole = to;
		return log;
	}
}
