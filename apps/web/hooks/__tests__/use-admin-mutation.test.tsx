import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { ApiError } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';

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

it('shows an error toast on 401 without invalidating', async () => {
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

  expect(await screen.findByRole('alert')).toHaveTextContent(
    '이 화면에서 쓸 수 없는 요청이에요. 페이지를 새로 고친 뒤 다시 해 주세요.',
  );
  // 세션이 끝났다면 다시 받아도 401만 늘어난다. 이동 여부는 AdminShell이 정한다.
  expect(invalidate).not.toHaveBeenCalled();
});

it('uses a custom error message and falls back to the default', async () => {
  const { wrapper } = setup();
  const custom = (error: unknown) =>
    error instanceof ApiError && error.code === 'CLIENT_TIMEOUT' ? '처리 중일 수 있어요.' : null;
  const fn = vi
    .fn<() => Promise<void>>()
    .mockRejectedValueOnce(new ApiError('CLIENT_TIMEOUT', '응답이 늦어지고 있습니다.', 0))
    .mockRejectedValueOnce(new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409));
  const { result } = renderHook(
    () =>
      useAdminMutation(fn, keys, {
        errorMessage: (error) => custom(error) ?? errorMessage(error),
      }),
    { wrapper },
  );

  act(() => result.current.mutate());
  expect(await screen.findByText('처리 중일 수 있어요.')).toBeInTheDocument();

  act(() => result.current.mutate());
  expect(await screen.findByText('이미 처리됐어요.')).toBeInTheDocument();
});

it('passes the variables to the error message', async () => {
  // given
  const { wrapper } = setup();
  const { result } = renderHook(
    () =>
      useAdminMutation<void, string>(
        () => Promise.reject(new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409)),
        keys,
        { errorMessage: (error, name) => `${name}: ${errorMessage(error)}` },
      ),
    { wrapper },
  );

  // when
  act(() => result.current.mutate('소모임31'));

  // then
  expect(await screen.findByText('소모임31: 이미 처리됐어요.')).toBeInTheDocument();
});

describe('awaitInvalidate', () => {
  function deferred() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  it('settles only after the awaited keys are refetched, then invalidates the rest', async () => {
    // given
    const { invalidate, wrapper } = setup();
    const refetch = deferred();
    invalidate.mockImplementation(({ queryKey } = {}) =>
      queryKey?.[1] === 'requests' ? refetch.promise : Promise.resolve(),
    );
    const onSettled = vi.fn();
    const { result } = renderHook(
      () =>
        useAdminMutation((id: number) => Promise.resolve(id), keys, {
          awaitInvalidate: [['admin', 'requests']],
        }),
      { wrapper },
    );

    // when
    act(() => result.current.mutate(1, { onSettled }));
    await vi.waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'requests'] }),
    );

    // then
    expect(onSettled).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
    await act(async () => refetch.resolve());
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
  });

  it('refetches the awaited keys after a failure too', async () => {
    // given
    const { invalidate, wrapper } = setup();
    const { result } = renderHook(
      () =>
        useAdminMutation(
          () => Promise.reject(new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409)),
          keys,
          { awaitInvalidate: [['admin', 'requests']] },
        ),
      { wrapper },
    );

    // when
    await act(() => result.current.mutateAsync().catch(() => undefined));

    // then
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'requests'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'members'] });
  });

  it('does not refetch the awaited keys on 401', async () => {
    // given
    const { invalidate, wrapper } = setup();
    const { result } = renderHook(
      () =>
        useAdminMutation(
          () => Promise.reject(new ApiError('AUTH_REQUIRED', '로그인이 필요해요.', 401)),
          keys,
          { awaitInvalidate: [['admin', 'requests']] },
        ),
      { wrapper },
    );

    // when
    await act(() => result.current.mutateAsync().catch(() => undefined));

    // then
    expect(invalidate).not.toHaveBeenCalled();
  });
});
