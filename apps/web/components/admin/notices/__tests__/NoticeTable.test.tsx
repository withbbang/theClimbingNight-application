import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NoticeTable } from '@/components/admin/notices/NoticeTable';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { mockServer, ok, type Reply } from '@/test-utils/server';
import type { NoticeSummaryResponse } from '@/types/api/notice';

const notice = (id: number, over: Partial<NoticeSummaryResponse> = {}): NoticeSummaryResponse => ({
  id,
  title: `공지${id}`,
  pinned: false,
  publishedAt: '2026-12-01T19:30:00+09:00',
  ...over,
});

const pageOf = (items: NoticeSummaryResponse[], page = 0, totalPages = 1): Reply =>
  ok({ items, page, size: 50, totalElements: items.length, totalPages });

it('shows pinned badge, publish time and a link to each notice', async () => {
  // given
  mockServer({
    '/notices?page=0&size=50': pageOf([notice(3, { pinned: true }), notice(2)]),
  });

  // when
  renderAdmin(<NoticeTable />);

  // then
  const link = await screen.findByRole('link', { name: '공지3' });
  expect(link).toHaveAttribute('href', '/admin/notices/3');
  expect(screen.getByRole('link', { name: '공지2' })).toHaveAttribute('href', '/admin/notices/2');
  expect(screen.getAllByText('고정')).toHaveLength(1);
  expect(screen.getAllByText('12월 1일(화) 19:30')).toHaveLength(2);
  expect(screen.getByRole('link', { name: '새 공지' })).toHaveAttribute(
    'href',
    '/admin/notices/new',
  );
});

it('shows the empty state', async () => {
  // given
  mockServer({ '/notices?page=0&size=50': pageOf([]) });

  // when
  renderAdmin(<NoticeTable />);

  // then
  expect(
    await screen.findByText('아직 공지가 없어요 — 새 공지를 올리면 앱 홈에 보여요.'),
  ).toBeInTheDocument();
});

it('pages by 50 and fetches the next page', async () => {
  // given
  const server = mockServer({
    '/notices?page=0&size=50': pageOf([notice(1)], 0, 2),
    '/notices?page=1&size=50': pageOf([notice(2)], 1, 2),
  });
  renderAdmin(<NoticeTable />);
  await screen.findByRole('link', { name: '공지1' });

  // when
  await userEvent.click(screen.getByRole('button', { name: /다음/ }));

  // then
  await waitFor(() => expect(server.paths).toContain('/notices?page=1&size=50'));
  expect(await screen.findByRole('link', { name: '공지2' })).toBeInTheDocument();
});

it('moves focus to the heading when focus was lost on arrival', async () => {
  // given
  mockServer({ '/notices?page=0&size=50': pageOf([notice(3)]) });

  // when
  renderAdmin(<NoticeTable />);

  // then
  expect(await screen.findByRole('heading', { name: '공지', level: 1 })).toHaveFocus();
});
