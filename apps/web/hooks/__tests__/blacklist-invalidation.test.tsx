import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { useMeetupWrite } from '@/hooks/use-admin-meetup';
import { useMemberBulkWrite } from '@/hooks/use-admin-members';
import { useRevokePenalty } from '@/hooks/use-admin-penalties';
import { adminMemberApi } from '@/lib/admin-member-api';
import { adminPenaltyApi } from '@/lib/admin-penalty-api';
import type { MemberResponse } from '@/types/api/member';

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

it('refreshes penalties and members after a meetup write', async () => {
  // given
  const { invalidate, wrapper } = setup();
  const { result } = renderHook(() => useMeetupWrite(1, async () => 'ok'), { wrapper });

  // when
  await act(() => result.current.mutateAsync());

  // then
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'penalties'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
});

it('refreshes meetups after a penalty is revoked', async () => {
  // given
  const { invalidate, wrapper } = setup();
  vi.spyOn(adminPenaltyApi, 'revoke').mockResolvedValue(undefined as never);
  const { result } = renderHook(() => useRevokePenalty(), { wrapper });

  // when
  await act(() => result.current.mutateAsync({ id: 1, reason: '실수' }));

  // then
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'meetups'] });
});

it('refreshes meetups after a bulk member write', async () => {
  // given
  const { invalidate, wrapper } = setup();
  vi.spyOn(adminMemberApi, 'revoke').mockResolvedValue(undefined as never);
  const { result } = renderHook(() => useMemberBulkWrite(() => undefined), { wrapper });

  // when
  await act(() =>
    result.current.mutateAsync({ kind: 'revoke', members: [{ userId: 1 } as MemberResponse] }),
  );

  // then
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'meetups'] });
});
