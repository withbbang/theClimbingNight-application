import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';

import { MeetupList } from '@/components/admin/meetups/MeetupList';
import { mockServer, ok } from '@/test-utils/server';
import type { MeetupSummaryResponse } from '@/types/api/meetup';

const meetup = (id: number, over: Partial<MeetupSummaryResponse> = {}): MeetupSummaryResponse => ({
  id,
  title: `벙${id}`,
  placeName: '클라이밍장',
  startsAt: '2027-01-10T10:30:00Z',
  endsAt: '2027-01-10T12:30:00Z',
  capacity: 12,
  confirmedCount: 8,
  waitlistCount: 0,
  status: 'OPEN',
  myStatus: null,
  ...over,
});

// 서울 2027-01-01 01:00
const NOW = new Date('2026-12-31T16:00:00Z');
const JAN = '/meetups?from=2027-01-01&to=2027-01-31';
const DEC = '/meetups?from=2026-12-01&to=2026-12-31';

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MotionConfig skipAnimations>
        <MeetupList now={NOW} />
      </MotionConfig>
    </QueryClientProvider>,
  );
}

const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

it('loads this month in Seoul time', async () => {
  // given
  const server = mockServer({ [JAN]: ok([meetup(1)]) });

  // when
  renderList();

  // then
  expect(
    await screen.findByRole('heading', { level: 1, name: '벙 2027년 1월' }),
  ).toBeInTheDocument();
  await screen.findByText('벙1');
  expect(server.paths).toEqual([JAN]);
});

it('moves between months', async () => {
  // given
  const server = mockServer({ [JAN]: ok([meetup(1)]), [DEC]: ok([meetup(2)]) });
  renderList();
  await screen.findByText('벙1');

  // when
  await userEvent.click(screen.getByRole('button', { name: '이전 달' }));

  // then
  expect(await screen.findByText('벙2')).toBeInTheDocument();
  expect(server.paths).toContain(DEC);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('벙 2026년 12월');

  // when
  await userEvent.click(screen.getByRole('button', { name: '이번 달' }));

  // then
  expect(
    await screen.findByRole('heading', { level: 1, name: '벙 2027년 1월' }),
  ).toBeInTheDocument();
});

it('shows date, title, place, people and stage', async () => {
  // given
  mockServer({
    [JAN]: ok([
      meetup(1, { waitlistCount: 2 }),
      meetup(2, { capacity: null }),
      meetup(3, { status: 'CANCELED' }),
    ]),
  });

  // when
  renderList();

  // then
  await screen.findByText('벙1');
  expect(rowOf('벙1')).toHaveTextContent('1월 10일(일) 19:30');
  expect(rowOf('벙1')).toHaveTextContent('클라이밍장');
  expect(rowOf('벙1')).toHaveTextContent('8/12 · 대기 2');
  expect(rowOf('벙2')).toHaveTextContent('8명');
  expect(within(rowOf('벙3')).getByText('취소됨')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '벙1' })).toHaveAttribute('href', '/admin/meetups/1');
});

it('links to new meetup', async () => {
  // given
  mockServer({ [JAN]: ok([]) });

  // when
  renderList();

  // then
  expect(await screen.findByRole('link', { name: '새 벙' })).toHaveAttribute(
    'href',
    '/admin/meetups/new',
  );
});

it('invites to open a meetup when the month is empty', async () => {
  // given
  mockServer({ [JAN]: ok([]) });

  // when
  renderList();

  // then
  expect(
    await screen.findByText('이 달에 연 벙이 없어요 — 새 벙을 열어 보세요.'),
  ).toBeInTheDocument();
});
