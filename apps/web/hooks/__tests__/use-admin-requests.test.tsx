import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { useApproveRequest } from '@/hooks/use-admin-requests';
import { adminMembershipApi } from '@/lib/admin-membership-api';
import type {
  MembershipRequestResponse,
  MembershipReviewItemResponse,
} from '@/types/api/membership';

afterEach(() => vi.restoreAllMocks());

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MotionConfig skipAnimations>
          <ToastProvider>{children}</ToastProvider>
        </MotionConfig>
      </QueryClientProvider>
    );
  }
  return { invalidate, wrapper };
}

it('refreshes the roster table and roster search after an approval', async () => {
  // given
  const { invalidate, wrapper } = setup();
  vi.spyOn(adminMembershipApi, 'approve').mockResolvedValue({} as MembershipRequestResponse);
  const { result } = renderHook(() => useApproveRequest(() => undefined), { wrapper });

  // when
  await act(() =>
    result.current.mutateAsync({
      request: { id: 1 } as MembershipReviewItemResponse,
      body: { createNew: true },
    }),
  );

  // then
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'roster'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'roster-members'] });
});
