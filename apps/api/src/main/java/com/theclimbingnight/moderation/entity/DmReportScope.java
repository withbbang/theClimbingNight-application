package com.theclimbingnight.moderation.entity;

import com.theclimbingnight.common.entity.BaseTimeEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** DM 신고를 접수한 시점에 신고자가 볼 수 있던 시작점. 신고자가 나중에 나가도 운영진 맥락 범위가 줄지 않게 따로 남긴다. */
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "dm_report_scopes")
public class DmReportScope extends BaseTimeEntity {

	@Id
	@Column(name = "report_id")
	private Long reportId;

	@Column(name = "visible_from_message_id", nullable = false)
	private long visibleFromMessageId;

	public static DmReportScope of(long reportId, long visibleFromMessageId) {
		DmReportScope scope = new DmReportScope();
		scope.reportId = reportId;
		scope.visibleFromMessageId = visibleFromMessageId;
		return scope;
	}
}
