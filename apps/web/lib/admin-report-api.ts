import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type {
  ReportTargetAction,
  ReportTargetResponse,
  ReportTargetType,
} from '@/types/api/moderation';

/** 카드가 커서 다른 표(50)보다 작게 받는다. */
export const REPORT_PAGE_SIZE = 20;

export const adminReportApi = {
  list(page: number) {
    return adminFetch<PageResponse<ReportTargetResponse>>(
      `/report-targets?page=${page}&size=${REPORT_PAGE_SIZE}`,
    );
  },

  /** 그 대상의 열린 신고를 모두 닫는다(204). */
  act(targetType: ReportTargetType, targetId: number, action: ReportTargetAction) {
    return adminFetch<void>(`/report-targets/${targetType}/${targetId}/actions`, {
      method: 'POST',
      body: { action },
    });
  },
};
