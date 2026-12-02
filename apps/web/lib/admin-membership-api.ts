import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type {
  BulkApproveResponse,
  MembershipApproveRequest,
  MembershipRequestResponse,
  MembershipReviewItemResponse,
} from '@/types/api/membership';
import type { RosterMemberResponse } from '@/types/api/roster';

export const REQUEST_PAGE_SIZE = 50;
export const ROSTER_SEARCH_SIZE = 20;

export const adminMembershipApi = {
  /** 승인을 기다리는 신청, 오래된 것부터. page는 0부터 센다. */
  pending(page: number) {
    return adminFetch<PageResponse<MembershipReviewItemResponse>>(
      `/membership-requests?status=PENDING&page=${page}&size=${REQUEST_PAGE_SIZE}`,
    );
  },

  approve(id: number, body: MembershipApproveRequest) {
    return adminFetch<MembershipRequestResponse>(`/membership-requests/${id}/approve`, {
      method: 'POST',
      body,
    });
  },

  /** 사유는 1~200자. 신청한 사람에게 보인다. */
  reject(id: number, reason: string) {
    return adminFetch<MembershipRequestResponse>(`/membership-requests/${id}/reject`, {
      method: 'POST',
      body: { reason },
    });
  },

  /** 명부 후보가 하나로 정해진 신청만 승인한다. 나머지는 건너뛴 수로 센다. */
  bulkApprove() {
    return adminFetch<BulkApproveResponse>('/membership-requests/bulk-approve', {
      method: 'POST',
    });
  },

  /** 회원과 연결되지 않은 명부만 찾는다. */
  searchRoster(q: string) {
    return adminFetch<PageResponse<RosterMemberResponse>>(
      `/roster-members?q=${encodeURIComponent(q)}&linked=false&page=0&size=${ROSTER_SEARCH_SIZE}`,
    );
  },
};
