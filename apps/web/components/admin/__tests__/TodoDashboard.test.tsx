import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TodoDashboard } from '@/components/admin/TodoDashboard';
import type { MeetupSummaryResponse } from '@/types/api/meetup';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import { MotionConfig } from 'motion/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';

const NOW = new Date('2026-12-02T03:00:00Z');

const page = (totalElements: number) =>
  ok({ items: [], page: 0, size: 1, totalElements, totalPages: 0 });

const meetup = (id: number, over: Partial<MeetupSummaryResponse>): MeetupSummaryResponse => ({
  id,
  title: `벙${id}`,
  placeName: null,
  startsAt: '2026-12-01T10:00:00Z',
  endsAt: '2026-12-01T12:00:00Z',
  capacity: null,
  confirmedCount: 0,
  waitlistCount: 0,
  status: 'OPEN',
  myStatus: null,
  ...over,
});

const PENDING = '/membership-requests?status=PENDING&page=0&size=1';
const INQUIRIES = '/inquiries?status=OPEN&page=0&size=1';
const REPORTS = '/report-targets?page=0&size=1';
const MEETUPS = '/meetups?from=2026-11-25&to=2026-12-02';

function renderDashboard(routes: Record<string, Reply | (() => Reply)>) {
  mockServer({ [PENDING]: page(12), [INQUIRIES]: page(3), [REPORTS]: page(0), ...routes });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MotionConfig skipAnimations>
        <TodoDashboard />
      </MotionConfig>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => vi.useRealTimers());

it('shows the three counts from totalElements', async () => {
  renderDashboard({ [MEETUPS]: ok([]) });

  expect(await screen.findByText('12')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  expect(screen.getByText('없어요')).toBeInTheDocument();
});

it('lists only ended, not canceled meetups, newest first', async () => {
  renderDashboard({
    [MEETUPS]: ok([
      meetup(1, { endsAt: '2026-12-01T12:00:00Z' }),
      meetup(2, { startsAt: '2026-12-03T10:00:00Z', endsAt: '2026-12-03T12:00:00Z' }),
      meetup(3, { status: 'CANCELED', endsAt: '2026-11-29T12:00:00Z' }),
      meetup(4, { startsAt: '2026-11-30T10:00:00Z', endsAt: null }),
    ]),
  });

  const list = await screen.findByRole('list');
  const rows = within(list).getAllByRole('link');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('벙1');
  expect(rows[1]).toHaveTextContent('벙4');
  expect(rows[0]).toHaveTextContent('참석 보정');
});

it('links each card to its page', async () => {
  renderDashboard({ [MEETUPS]: ok([meetup(7, {})]) });

  expect(await screen.findByRole('link', { name: /승인 대기/ })).toHaveAttribute(
    'href',
    '/admin/requests',
  );
  expect(screen.getByRole('link', { name: /답하지 않은 문의/ })).toHaveAttribute(
    'href',
    '/admin/inquiries',
  );
  expect(screen.getByRole('link', { name: /신고/ })).toHaveAttribute('href', '/admin/reports');
  expect(await screen.findByRole('link', { name: /벙7/ })).toHaveAttribute(
    'href',
    '/admin/meetups/7',
  );
});

it('shows an empty message when no meetup ended this week', async () => {
  renderDashboard({ [MEETUPS]: ok([]) });

  expect(await screen.findByText('지난 7일 동안 끝난 벙이 없어요')).toBeInTheDocument();
});

it('keeps other cards when one count fails', async () => {
  let reply: Reply = fail(500, 'COMMON_INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.');
  renderDashboard({ [MEETUPS]: ok([]), [INQUIRIES]: () => reply });

  expect(await screen.findByText('12')).toBeInTheDocument();
  const retry = await screen.findByRole('button', { name: '다시 시도' });
  expect(screen.getAllByRole('button', { name: '다시 시도' })).toHaveLength(1);

  reply = page(3);
  await userEvent.click(retry);
  expect(await screen.findByText('3')).toBeInTheDocument();
});

it('paints cards and meetup rows only with theme color tokens', async () => {
  renderDashboard({ [MEETUPS]: ok([meetup(1, {})]) });

  const meetupLink = await screen.findByRole('link', { name: /벙1/ });
  await screen.findByText('12');
  const cards = screen.getAllByRole('link').filter((link) => link !== meetupLink);
  // 색은 globals.css 변수에서만 가져온다. 팔레트 색(white 등)을 쓰면 테마와 따로 논다.
  for (const element of [...cards, meetupLink]) {
    expect(element.className).not.toMatch(/\bwhite\b/);
    expect(element).toHaveClass('bg-surface/60', 'hover:bg-surface');
  }
});
