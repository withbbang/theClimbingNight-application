import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { ok, type Reply } from '@/test-utils/server';
import type { RosterMemberResponse } from '@/types/api/roster';

export const roster = (
  id: number,
  over: Partial<RosterMemberResponse> = {},
): RosterMemberResponse => ({
  id,
  somoimNickname: `소모임${id}`,
  note: null,
  source: 'IMPORT',
  userId: null,
  ...over,
});

export const pageOf = (items: RosterMemberResponse[]): Reply =>
  ok({ items, page: 0, size: 50, totalElements: items.length, totalPages: 1 });

export function renderAdmin(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MotionConfig skipAnimations>{ui}</MotionConfig>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
