import { useQuery } from '@tanstack/react-query';

import { adminFetch } from '@/lib/api';
import { addDays, todayKst } from '@/lib/kst';
import type { PageResponse } from '@/types/api/common';
import type { MeetupSummaryResponse } from '@/types/api/meetup';

/** 처리할 일 카드와 레일 배지가 읽는 건수의 공통 키. 조치·답변이 함께 무효화한다. */
export const ADMIN_TODO_KEY = ['admin', 'todo'] as const;

const count = (path: string) => async () =>
  (await adminFetch<PageResponse<unknown>>(path)).totalElements;

const endedAt = (meetup: MeetupSummaryResponse) =>
  new Date(meetup.endsAt ?? meetup.startsAt).getTime();

/** 승인을 기다리는 신청 수. 처리할 일 카드와 레일 배지가 같이 읽는다. */
export function usePendingRequestCount() {
  return useQuery({
    queryKey: [...ADMIN_TODO_KEY, 'pending'],
    queryFn: count('/membership-requests?status=PENDING&page=0&size=1'),
  });
}

/** 답을 기다리는 문의 수. 처리할 일 카드와 레일 배지가 같이 읽는다. */
export function useOpenInquiryCount() {
  return useQuery({
    queryKey: [...ADMIN_TODO_KEY, 'inquiries'],
    queryFn: count('/inquiries?status=OPEN&page=0&size=1'),
  });
}

/** 처리할 신고 대상 수. 처리할 일 카드와 레일 배지가 같이 읽는다. */
export function useReportTargetCount() {
  return useQuery({
    queryKey: [...ADMIN_TODO_KEY, 'reports'],
    queryFn: count('/report-targets?page=0&size=1'),
  });
}

/** 처리할 일 첫 화면. 건수 셋과 최근 끝난 벙을 따로 받아, 하나가 실패해도 나머지는 보인다. */
export function useAdminTodo() {
  const today = todayKst();
  const from = addDays(today, -7);
  return {
    pending: usePendingRequestCount(),
    openInquiries: useOpenInquiryCount(),
    reportTargets: useReportTargetCount(),
    recentMeetups: useQuery({
      queryKey: [...ADMIN_TODO_KEY, 'meetups', from, today],
      queryFn: () => adminFetch<MeetupSummaryResponse[]>(`/meetups?from=${from}&to=${today}`),
      // 끝난 시각 비교는 받은 뒤 한다. 이미 끝난 것만, 늦게 끝난 순.
      select: (meetups) => {
        const now = Date.now();
        return meetups
          .filter((meetup) => meetup.status !== 'CANCELED' && endedAt(meetup) < now)
          .sort((a, b) => endedAt(b) - endedAt(a));
      },
    }),
  };
}
