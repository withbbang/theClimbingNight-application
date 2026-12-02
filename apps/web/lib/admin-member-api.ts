import type { SortState } from '@/components/ui/DataTable';
import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type { MemberPeriod, MemberResponse, RoleChangeResponse } from '@/types/api/member';
import type { RoleChangeLogResponse } from '@/types/api/role-change';

export const MEMBER_PAGE_SIZE = 50;
export const ROLE_CHANGE_PAGE_SIZE = 20;
/** 활성 운영진 전부를 한 번에 받는다(100명을 넘지 않는다고 본다). */
const ADMIN_LIST_SIZE = 100;

export interface MemberListParams {
  q: string;
  /** null이면 동호회원과 운영진 모두. API는 USER를 받지 않는다. */
  role: 'MEMBER' | 'ADMIN' | null;
  period: MemberPeriod;
  sort: SortState;
  /** 0부터 센다. */
  page: number;
}

export const adminMemberApi = {
  list({ q, role, period, sort, page }: MemberListParams) {
    const params = new URLSearchParams({ q });
    if (role) {
      params.set('role', role);
    }
    params.set('period', period);
    params.set('sort', `${sort.key},${sort.dir}`);
    params.set('page', String(page));
    params.set('size', String(MEMBER_PAGE_SIZE));
    return adminFetch<PageResponse<MemberResponse>>(`/members?${params.toString()}`);
  },

  admins() {
    return adminFetch<PageResponse<MemberResponse>>(
      `/members?role=ADMIN&sort=nickname,asc&page=0&size=${ADMIN_LIST_SIZE}`,
    );
  },

  /** 등급 변경 기록, 최근 것부터. page는 0부터 센다. */
  roleChanges(page: number) {
    return adminFetch<PageResponse<RoleChangeLogResponse>>(
      `/role-changes?page=${page}&size=${ROLE_CHANGE_PAGE_SIZE}`,
    );
  },

  changeRole(userId: number, role: 'ADMIN' | 'MEMBER') {
    return adminFetch<RoleChangeResponse>(`/users/${userId}/role`, {
      method: 'PUT',
      body: { role },
    });
  },

  /** 동호회원 자격 해제. 일반회원이 되고 다가오는 벙 신청이 취소된다. */
  revoke(userId: number) {
    return adminFetch<void>(`/members/${userId}`, { method: 'DELETE' });
  },
};
