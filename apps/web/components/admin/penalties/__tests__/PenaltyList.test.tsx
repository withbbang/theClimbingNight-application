import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PenaltyList } from '@/components/admin/penalties/PenaltyList';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { mockServer, ok } from '@/test-utils/server';
import type { PenaltySummaryResponse } from '@/types/api/penalty';

const summary = (
  id: number,
  over: Partial<PenaltySummaryResponse> = {},
): PenaltySummaryResponse => ({
  rosterMemberId: id,
  somoimNickname: `소모임${id}`,
  totalCount: 2,
  recentCount: 0,
  ...over,
});

const pageOf = (items: PenaltySummaryResponse[], page = 0, totalPages = 1) =>
  ok({ items, page, size: 50, totalElements: items.length, totalPages });

it('lists people with active records and links to the detail', async () => {
  // given
  mockServer({
    '/penalties?page=0&size=50': pageOf([
      summary(7, { totalCount: 3, recentCount: 2 }),
      summary(8, { totalCount: 1, recentCount: 0 }),
    ]),
  });

  // when
  renderAdmin(<PenaltyList />);

  // then
  const link = await screen.findByRole('link', { name: '소모임7' });
  expect(link).toHaveAttribute('href', '/admin/penalties/7');
  const recent = within(link.closest('tr') as HTMLElement).getAllByRole('cell');
  expect(recent[1]).toHaveTextContent('3');
  expect(recent[2]).toHaveTextContent('2');
  expect(recent[2].querySelector('.bg-danger')).not.toBeNull();
  const quiet = within(screen.getByRole('link', { name: '소모임8' }).closest('tr') as HTMLElement);
  expect(quiet.getAllByRole('cell')[2].querySelector('.bg-danger')).toBeNull();
});

it('shows the empty state', async () => {
  // given
  mockServer({ '/penalties?page=0&size=50': pageOf([]) });

  // when
  renderAdmin(<PenaltyList />);

  // then
  expect(
    await screen.findByText(
      '기록이 있는 사람이 없어요 — 늦은 취소를 기록하거나 노쇼로 바꾸면 여기에 보여요.',
    ),
  ).toBeInTheDocument();
});

it('pages by 50', async () => {
  // given
  const server = mockServer({
    '/penalties?page=0&size=50': pageOf([summary(1)], 0, 2),
    '/penalties?page=1&size=50': pageOf([summary(2)], 1, 2),
  });
  renderAdmin(<PenaltyList />);
  await screen.findByText('소모임1');

  // when
  await userEvent.click(screen.getByRole('button', { name: /다음/ }));

  // then
  await screen.findByText('소모임2');
  expect(server.paths.at(-1)).toBe('/penalties?page=1&size=50');
});
