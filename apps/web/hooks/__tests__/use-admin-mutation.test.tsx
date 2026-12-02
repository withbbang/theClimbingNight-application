import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { ApiError } from '@/lib/api-error';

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
  return { client, invalidate, wrapper };
}

const keys = [
  ['admin', 'members'],
  ['admin', 'summary'],
];

it('invalidates keys after success and failure', async () => {
  const { invalidate, wrapper } = setup();
  const fn = vi
    .fn<(id: number) => Promise<string>>()
    .mockResolvedValueOnce('ok')
    .mockRejectedValueOnce(new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409));
  const { result } = renderHook(() => useAdminMutation(fn, keys), { wrapper });

  await act(() => result.current.mutateAsync(1));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'summary'] });

  invalidate.mockClear();
  await act(() => result.current.mutateAsync(2).catch(() => undefined));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'summary'] });
});

it('shows the success toast', async () => {
  const { wrapper } = setup();
  const onSuccess = vi.fn();
  const { result } = renderHook(
    () =>
      useAdminMutation((id: number) => Promise.resolve(id * 2), keys, {
        success: '운영진으로 올렸어요',
        onSuccess,
      }),
    { wrapper },
  );

  act(() => result.current.mutate(3));

  expect(await screen.findByText('운영진으로 올렸어요')).toBeInTheDocument();
  expect(onSuccess).toHaveBeenCalledWith(6, 3);
});

it('shows the error message toast', async () => {
  const { wrapper } = setup();
  const { result } = renderHook(
    () =>
      useAdminMutation(
        () => Promise.reject(new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409)),
        keys,
        { success: '처리했어요' },
      ),
    { wrapper },
  );

  act(() => result.current.mutate());

  expect(await screen.findByRole('alert')).toHaveTextContent('이미 처리됐어요.');
  expect(screen.queryByText('처리했어요')).not.toBeInTheDocument();
});

it('leaves a 401 to the shell without a toast or refetching', async () => {
  const { invalidate, wrapper } = setup();
  const { result } = renderHook(
    () =>
      useAdminMutation(
        () => Promise.reject(new ApiError('AUTH_REQUIRED', '로그인이 필요해요.', 401)),
        keys,
      ),
    { wrapper },
  );

  act(() => result.current.mutate());

  await waitFor(() => expect(result.current.isError).toBe(true));
  // 세션이 끝났다면 다시 받아도 401만 늘어난다. 이동 여부는 AdminShell이 정한다.
  expect(invalidate).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
