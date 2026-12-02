import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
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

it('hides the badge when nothing is pending', async () => {
  // given
  const server = mockServer({ [PENDING_COUNT_PATH]: countOf(0) });

  // when
  const { client } = renderRail();

  // then
  await vi.waitFor(() => expect(server.paths).toContain(PENDING_COUNT_PATH));
  // 응답이 반영될 때까지 기다린다.
  await vi.waitFor(() => expect(client.isFetching()).toBe(0));
  expect(within(requestsLink()).queryByLabelText(/승인 대기 \d+건/)).not.toBeInTheDocument();
  expect(requestsLink()).toHaveAccessibleName('승인 대기');
});
