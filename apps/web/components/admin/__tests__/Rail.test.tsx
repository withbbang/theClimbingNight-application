import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { Rail } from '@/components/admin/Rail';
import { mockServer, ok } from '@/test-utils/server';

const PENDING_COUNT_PATH = '/membership-requests?status=PENDING&page=0&size=1';

const countOf = (totalElements: number) =>
  ok({ items: [], page: 0, size: 1, totalElements, totalPages: totalElements });

function renderRail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <MotionConfig skipAnimations>
        <Rail
          me={{ id: 1, nickname: '크림프장인', role: 'ADMIN' }}
          pathname="/admin"
          pending={false}
          onLogout={vi.fn()}
          onLogoutAll={vi.fn()}
        />
      </MotionConfig>
    </QueryClientProvider>,
  );
  return { client, ...result };
}

const requestsLink = () => screen.getByRole('link', { name: /승인 대기/ });

it('shows the pending count as a hold badge on 승인 대기', async () => {
  // given
  mockServer({ [PENDING_COUNT_PATH]: countOf(3) });

  // when
  renderRail();

  // then
  const badge = await screen.findByLabelText('승인 대기 3건');
  expect(badge).toHaveTextContent('3');
  expect(badge).toHaveClass('hold');
  expect(requestsLink()).toContainElement(badge);
  expect(requestsLink()).toHaveAttribute('href', '/admin/requests');
});

it('removes the badge when the pending count drops to zero', async () => {
  // given
  let count = 3;
  mockServer({ [PENDING_COUNT_PATH]: () => countOf(count) });
  const { client } = renderRail();
  const badge = await screen.findByLabelText('승인 대기 3건');

  // when
  count = 0;
  await act(() => client.invalidateQueries({ queryKey: ['admin', 'todo', 'pending'] }));

  // then
  await waitFor(() => expect(badge).not.toBeInTheDocument());
  expect(within(requestsLink()).queryByLabelText(/승인 대기 \d+건/)).not.toBeInTheDocument();
  expect(requestsLink()).toHaveAccessibleName('승인 대기');
});

it('shows no badge when nothing is pending from the start', async () => {
  // given
  const server = mockServer({ [PENDING_COUNT_PATH]: countOf(0) });

  // when
  const { client } = renderRail();

  // then
  // 응답이 화면에 반영된 것(질의 성공)을 본 뒤에 없음을 확인한다.
  await waitFor(() => expect(client.getQueryData(['admin', 'todo', 'pending'])).toBe(0));
  await act(async () => {});
  expect(server.paths).toContain(PENDING_COUNT_PATH);
  expect(within(requestsLink()).queryByLabelText(/승인 대기 \d+건/)).not.toBeInTheDocument();
  expect(requestsLink()).toHaveAccessibleName('승인 대기');
});

it('fits a 99+ badge inside the narrow rail', async () => {
  // given
  mockServer({ [PENDING_COUNT_PATH]: countOf(120) });

  // when
  renderRail();

  // then
  const badge = await screen.findByLabelText('승인 대기 120건');
  expect(badge).toHaveTextContent('99+');
  // jsdom은 배치를 재지 못해 좁은 레일(max-lg)에서 쓰는 클래스를 확인한다.
  expect(badge).toHaveClass('max-lg:text-[10px]', 'max-lg:px-1', 'max-lg:-right-1');
});

it('shows the open inquiry count as a badge on 문의', async () => {
  // given
  mockServer({
    [PENDING_COUNT_PATH]: countOf(0),
    '/inquiries?status=OPEN&page=0&size=1': countOf(2),
  });

  // when
  renderRail();

  // then
  const badge = await screen.findByLabelText('문의 2건');
  expect(badge).toHaveTextContent('2');
  expect(screen.getByRole('link', { name: /문의/ })).toHaveAttribute('href', '/admin/inquiries');
});

it('shows the report target count as a badge on 신고', async () => {
  // given
  mockServer({
    [PENDING_COUNT_PATH]: countOf(0),
    '/report-targets?page=0&size=1': countOf(4),
  });

  // when
  renderRail();

  // then
  const badge = await screen.findByLabelText('신고 4건');
  expect(badge).toHaveTextContent('4');
  expect(screen.getByRole('link', { name: /신고/ })).toHaveAttribute('href', '/admin/reports');
});
