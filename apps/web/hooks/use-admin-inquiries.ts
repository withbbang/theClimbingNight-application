import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { adminInquiryApi, type InquiryStatus } from '@/lib/admin-inquiry-api';

export const ADMIN_INQUIRIES_KEY = ['admin', 'inquiries'] as const;

export const inquiryKeys = {
  lists: () => [...ADMIN_INQUIRIES_KEY, 'list'] as const,
  list: (status: InquiryStatus, page: number) =>
    [...ADMIN_INQUIRIES_KEY, 'list', status, page] as const,
  detail: (id: number) => [...ADMIN_INQUIRIES_KEY, id] as const,
};

/** 문의 한 페이지(0부터). 페이지를 넘기는 동안 이전 페이지를 그대로 보여 준다. */
export function useAdminInquiries(status: InquiryStatus, page: number) {
  return useQuery({
    queryKey: inquiryKeys.list(status, page),
    queryFn: () => adminInquiryApi.list(status, page),
    placeholderData: keepPreviousData,
  });
}

export function useAdminInquiry(id: number | null) {
  return useQuery({
    queryKey: inquiryKeys.detail(id ?? 0),
    queryFn: () => adminInquiryApi.get(id as number),
    enabled: id !== null,
  });
}
