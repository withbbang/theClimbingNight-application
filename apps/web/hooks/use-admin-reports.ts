import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { ADMIN_TODO_KEY } from '@/hooks/use-admin-todo';
import { adminReportApi } from '@/lib/admin-report-api';
import type { ReportTargetAction, ReportTargetType } from '@/types/api/moderation';

export const ADMIN_REPORTS_KEY = ['admin', 'reports'] as const;

/** 목록의 사진 주소(presigned)는 5분이면 만료되니 그보다 짧게 다시 받는다. 창이 보일 때만 돈다. */
export const REPORTS_REFETCH_MS = 4 * 60 * 1000;

/** 신고 대상 한 페이지(0부터). 페이지를 넘기는 동안 이전 페이지를 그대로 보여 준다. */
export function useAdminReports(page: number) {
  return useQuery({
    queryKey: [...ADMIN_REPORTS_KEY, page],
    queryFn: () => adminReportApi.list(page),
    placeholderData: keepPreviousData,
    refetchInterval: REPORTS_REFETCH_MS,
  });
}

export interface ReportActionVariables {
  targetType: ReportTargetType;
  targetId: number;
  action: ReportTargetAction;
}

/**
 * 조치하면 그 대상의 열린 신고가 모두 닫혀 목록에서 빠진다. 다른 운영진이 먼저 처리했어도(400·409) 다시 받는다.
 * 목록과 처리할 일 건수를 다시 받은 뒤에 끝나, 확인 상자가 새 목록을 보고 닫힌다.
 */
export function useReportAction() {
  return useAdminMutation(
    async ({ targetType, targetId, action }: ReportActionVariables) => {
      await adminReportApi.act(targetType, targetId, action);
      return true;
    },
    [ADMIN_REPORTS_KEY, ADMIN_TODO_KEY],
    { awaitInvalidate: [ADMIN_REPORTS_KEY, ADMIN_TODO_KEY] },
  );
}
