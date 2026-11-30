package com.theclimbingnight.moderation.dto;

import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import java.util.List;

/**
 * DM_MESSAGE 신고 대상의 운영진용 맥락. before·after는 신고한 첫 사람이 볼 수 있던 범위 안의 앞뒤 각 10개(오래된 순)이고,
 * 그 사람의 멤버 행이 없으면 빈 목록이다.
 */
public record ReportDmMessageResponse(long roomId, String roomType, DmAdminMessageResponse message,
		List<DmAdminMessageResponse> before, List<DmAdminMessageResponse> after) {
}
