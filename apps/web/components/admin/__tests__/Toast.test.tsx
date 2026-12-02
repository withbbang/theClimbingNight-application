import { act, screen, waitFor } from '@testing-library/react';

import { ToastProvider, useToast } from '@/components/admin/Toast';
import { renderWithMotion } from '@/test-utils/motion';

function Trigger({ message, tone }: { message: string; tone?: 'success' | 'error' }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show(message, tone)}>
      알리기
    </button>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

it('shows a message and removes it after 4 seconds', async () => {
  // given
  // 시계만 당기고, 나가는 움직임의 프레임은 실제 시간으로 흐르게 둔다.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderWithMotion(
    <ToastProvider>
      <Trigger message="동호회원으로 내렸어요" />
    </ToastProvider>,
  );

  // when
  act(() => screen.getByRole('button', { name: '알리기' }).click());
  act(() => screen.getByRole('button', { name: '알리기' }).click());

  // then
  expect(screen.getAllByText('동호회원으로 내렸어요')).toHaveLength(2);

  // 실제 시간도 조금 흐르므로 경계 바로 앞이 아니라 넉넉히 앞에서 본다.
  act(() => vi.advanceTimersByTime(3_000));
  expect(screen.getAllByText('동호회원으로 내렸어요')).toHaveLength(2);

  act(() => vi.advanceTimersByTime(1_000));
  await waitFor(() => expect(screen.queryByText('동호회원으로 내렸어요')).not.toBeInTheDocument());
});

it('error toasts use role alert', () => {
  // given
  renderWithMotion(
    <ToastProvider>
      <Trigger message="권한이 없어요" tone="error" />
    </ToastProvider>,
  );

  // when
  act(() => screen.getByRole('button', { name: '알리기' }).click());

  // then
  expect(screen.getByRole('alert')).toHaveTextContent('권한이 없어요');
});

it('keeps a polite live region before any toast', () => {
  // when
  renderWithMotion(
    <ToastProvider>
      <Trigger message="동호회원으로 내렸어요" />
    </ToastProvider>,
  );

  // then
  const region = screen.getByRole('status', { name: '알림' });
  expect(region).toHaveAttribute('aria-live', 'polite');
  expect(region).toBeEmptyDOMElement();

  act(() => screen.getByRole('button', { name: '알리기' }).click());
  expect(region).toHaveTextContent('동호회원으로 내렸어요');
});

it('keeps error toasts for 8 seconds', async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderWithMotion(
    <ToastProvider>
      <Trigger message="권한이 없어요" tone="error" />
    </ToastProvider>,
  );

  // when
  act(() => screen.getByRole('button', { name: '알리기' }).click());

  // then
  act(() => vi.advanceTimersByTime(7_000));
  // 이미 지워졌다면 나가는 움직임이 끝날 틈을 준 뒤 본다.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByRole('alert')).toHaveTextContent('권한이 없어요');

  act(() => vi.advanceTimersByTime(1_000));
  await waitFor(() => expect(screen.queryByText('권한이 없어요')).not.toBeInTheDocument());
});
