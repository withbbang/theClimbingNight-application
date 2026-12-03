import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { NOTICES_KEY } from '@/hooks/use-notices';
import { adminNoticeApi } from '@/lib/admin-notice-api';

export const ADMIN_NOTICES_KEY = ['admin', 'notices'] as const;
/** 앱 홈·공개 공지 화면이 쓰는 키(`use-notices.ts`). 쓰기가 함께 무효화한다. */
export const PUBLIC_NOTICES_KEY = NOTICES_KEY;

export const noticeKeys = {
  list: (page: number) => [...ADMIN_NOTICES_KEY, 'list', page] as const,
  lists: () => [...ADMIN_NOTICES_KEY, 'list'] as const,
  detail: (id: number) => [...ADMIN_NOTICES_KEY, id] as const,
};

/** 공지 한 페이지(0부터). 페이지를 넘기는 동안 이전 페이지를 그대로 보여 준다. */
export function useAdminNotices(page: number) {
  return useQuery({
    queryKey: noticeKeys.list(page),
    queryFn: () => adminNoticeApi.list(page),
    placeholderData: keepPreviousData,
  });
}

/** `active`가 false면 다시 받지 않는다(지운 공지가 404로 바뀌지 않게). */
export function useAdminNotice(id: number | null, active = true) {
  return useQuery({
    queryKey: noticeKeys.detail(id ?? 0),
    queryFn: () => adminNoticeApi.get(id as number),
    enabled: id !== null && active,
  });
}
