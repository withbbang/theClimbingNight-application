import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type { InquiryAdminResponse } from '@/types/api/inquiry';

export const INQUIRY_PAGE_SIZE = 50;

export type InquiryStatus = InquiryAdminResponse['status'];

export const adminInquiryApi = {
  list(status: InquiryStatus, page: number) {
    return adminFetch<PageResponse<InquiryAdminResponse>>(
      `/inquiries?status=${status}&page=${page}&size=${INQUIRY_PAGE_SIZE}`,
    );
  },

  get(id: number) {
    return adminFetch<InquiryAdminResponse>(`/inquiries/${id}`);
  },

  answer(id: number, answer: string) {
    return adminFetch<InquiryAdminResponse>(`/inquiries/${id}/answer`, {
      method: 'PUT',
      body: { answer },
    });
  },
};
