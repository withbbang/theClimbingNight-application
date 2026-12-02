import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { MemberTable } from '@/components/admin/members/MemberTable';
import { ToastProvider } from '@/components/admin/Toast';
import { ok, type Reply } from '@/test-utils/server';
import type { MemberResponse } from '@/types/api/member';

export const member = (userId: number, over: Partial<MemberResponse> = {}): MemberResponse => ({
  userId,
  nickname: `회원${userId}`,
  role: 'MEMBER',
  rosterMemberId: 100 + userId,
  somoimNickname: `소모임${userId}`,
  joinedAt: '2026-03-01T10:00:00+09:00',
  attendance: { attended: 0, total: 0, rate: null },
  penalties: { total: 0, recent: 0 },
  ...over,
});

export const pageOf = (items: MemberResponse[], page = 0, totalPages = 1): Reply =>
  ok({ items, page, size: 50, totalElements: items.length, totalPages });

interface PathParams {
  q?: string;
  role?: string;
  period?: string;
  sort?: string;
  page?: number;
}

/** 화면이 보내는 목록 경로. 쿼리 순서까지 같아야 한다. */
export function membersPath({
  q = '',
  role,
  period = 'QUARTER',
  sort = 'nickname,asc',
  page = 0,
}: PathParams = {}) {
  const params = new URLSearchParams({ q });
  if (role) {
    params.set('role', role);
  }
  params.set('period', period);
  params.set('sort', sort);
  params.set('page', String(page));
  params.set('size', '50');
  return `/members?${params.toString()}`;
}

export function renderMembers(initialRole?: 'MEMBER' | 'ADMIN' | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <MotionConfig skipAnimations>
            <MemberTable initialRole={initialRole} />
          </MotionConfig>
        </ToastProvider>
      </QueryClientProvider>,
    ),
  };
}
