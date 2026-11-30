package com.theclimbingnight.moderation.repository;

import com.theclimbingnight.moderation.entity.DmReportScope;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DmReportScopeRepository extends JpaRepository<DmReportScope, Long> {

	/** 신고자가 그 메시지를 신고할 때 남긴 보이는 시작점. */
	@Query("""
			select s.visibleFromMessageId from DmReportScope s, Report r
			where r.id = s.reportId and r.reporterId = :reporterId
			  and r.targetType = com.theclimbingnight.moderation.entity.ReportTargetType.DM_MESSAGE
			  and r.targetId = :messageId
			""")
	Optional<Long> findVisibleFrom(@Param("reporterId") long reporterId, @Param("messageId") long messageId);
}
