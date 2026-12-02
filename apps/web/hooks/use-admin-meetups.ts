import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { monthRange } from '@/lib/kst';

export const ADMIN_MEETUPS_KEY = ['admin', 'meetups'] as const;
/** 벙 쓰기가 함께 무효화한다(처리할 일의 최근 끝난 벙). */
export const ADMIN_TODO_KEY = ['admin', 'todo'] as const;

export const meetupKeys = {
  list: (month: string) => [...ADMIN_MEETUPS_KEY, 'list', month] as const,
  detail: (id: number) => [...ADMIN_MEETUPS_KEY, id] as const,
  applications: (id: number) => [...ADMIN_MEETUPS_KEY, id, 'applications'] as const,
};

/** 한 달('YYYY-MM')의 벙. 달을 옮기는 동안 이전 달을 그대로 보여 준다. */
export function useAdminMeetups(month: string) {
  return useQuery({
    queryKey: meetupKeys.list(month),
    queryFn: () => {
      const { from, to } = monthRange(month);
      return adminMeetupApi.list(from, to);
    },
    placeholderData: keepPreviousData,
  });
}

/** 벙 한 건(수정·복제 화면). 쿠키로 읽는 운영진용 상세. */
export function useAdminMeetup(id: number | null) {
  return useQuery({
    queryKey: meetupKeys.detail(id ?? 0),
    queryFn: () => adminMeetupApi.get(id as number),
    enabled: id !== null,
  });
}
