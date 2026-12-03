import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type { NoticeRequest, NoticeResponse, NoticeSummaryResponse } from '@/types/api/notice';

export const NOTICE_PAGE_SIZE = 50;

/** 공지 조회는 공개 API라 쿠키를 무시하지만 관리자 화면은 한 경로(`adminFetch`)로 부른다. */
export const adminNoticeApi = {
  list(page: number) {
    return adminFetch<PageResponse<NoticeSummaryResponse>>(
      `/notices?page=${page}&size=${NOTICE_PAGE_SIZE}`,
    );
  },

  get(id: number) {
    return adminFetch<NoticeResponse>(`/notices/${id}`);
  },

  create(body: NoticeRequest) {
    return adminFetch<NoticeResponse>('/notices', { method: 'POST', body });
  },

  update(id: number, body: NoticeRequest) {
    return adminFetch<NoticeResponse>(`/notices/${id}`, { method: 'PUT', body });
  },

  remove(id: number) {
    return adminFetch<void>(`/notices/${id}`, { method: 'DELETE' });
  },
};
