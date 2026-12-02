import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type {
  PenaltyResponse,
  PenaltySummaryResponse,
  RosterPenaltiesResponse,
} from '@/types/api/penalty';

export const PENALTY_PAGE_SIZE = 50;

export const adminPenaltyApi = {
  /** 활성 기록이 있는 명부별 요약. page는 0부터. */
  summaries(page: number) {
    return adminFetch<PageResponse<PenaltySummaryResponse>>(
      `/penalties?page=${page}&size=${PENALTY_PAGE_SIZE}`,
    );
  },

  ofRoster(rosterMemberId: number) {
    return adminFetch<RosterPenaltiesResponse>(`/roster-members/${rosterMemberId}/penalties`);
  },

  revoke(id: number, reason: string) {
    return adminFetch<PenaltyResponse>(`/penalties/${id}/revoke`, {
      method: 'POST',
      body: { reason },
    });
  },
};
