import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { InquiryTable } from '@/components/admin/inquiries/InquiryTable';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { mockServer, ok, type Reply } from '@/test-utils/server';
import type { InquiryAdminResponse } from '@/types/api/inquiry';

const inquiry = (id: number, over: Partial<InquiryAdminResponse> = {}): InquiryAdminResponse => ({
  id,
  title: `문의${id}`,
  body: '내용',
  status: 'OPEN',
  answer: null,
  answeredAt: null,
  createdAt: '2026-12-01T19:30:00+09:00',
  userId: 7,
  nickname: '클라이머',
  ...over,
});

const pageOf = (items: InquiryAdminResponse[], page = 0, totalPages = 1): Reply =>
  ok({ items, page, size: 50, totalElements: items.length, totalPages });

const OPEN = '/inquiries?status=OPEN&page=0&size=50';
const ANSWERED = '/inquiries?status=ANSWERED&page=0&size=50';

it('lists open inquiries with asker, time and a link', async () => {
  mockServer({ [OPEN]: pageOf([inquiry(9), inquiry(8, { nickname: null })]) });

  renderAdmin(<InquiryTable />);

  const link = await screen.findByRole('link', { name: '문의9' });
  expect(link).toHaveAttribute('href', '/admin/inquiries/9');
  expect(screen.getByRole('columnheader', { name: '문의한 사람' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: '받은 시각' })).toBeInTheDocument();
  expect(screen.getByText('클라이머')).toBeInTheDocument();
  expect(screen.getByText('탈퇴한 회원')).toBeInTheDocument();
  expect(screen.getAllByText('12월 1일(화) 19:30')).toHaveLength(2);
  expect(screen.getByRole('button', { name: '답변 대기' })).toHaveAttribute('aria-pressed', 'true');
});

it('switches to answered inquiries', async () => {
  const server = mockServer({
    [OPEN]: pageOf([inquiry(9)]),
    [ANSWERED]: pageOf([inquiry(5, { status: 'ANSWERED' })]),
  });
  renderAdmin(<InquiryTable />);
  await screen.findByRole('link', { name: '문의9' });

  await userEvent.click(screen.getByRole('button', { name: '답변 완료' }));

  await waitFor(() => expect(server.paths).toContain(ANSWERED));
  expect(await screen.findByRole('link', { name: '문의5' })).toBeInTheDocument();
});

it('shows the empty state for the selected status', async () => {
  mockServer({ [OPEN]: pageOf([]), [ANSWERED]: pageOf([]) });
  renderAdmin(<InquiryTable />);
  expect(await screen.findByText('답할 문의가 없어요')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '답변 완료' }));

  expect(await screen.findByText('답한 문의가 없어요')).toBeInTheDocument();
});

it('goes back a page when the last page empties', async () => {
  // given: 다른 운영진이 두 번째 페이지의 마지막 문의에 먼저 답했다
  let answered = false;
  const server = mockServer({
    [OPEN]: pageOf([inquiry(1)], 0, 2),
    '/inquiries?status=OPEN&page=1&size=50': () =>
      answered ? pageOf([], 1, 1) : pageOf([inquiry(2)], 1, 2),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <InquiryTable />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: /다음/ }));
  await screen.findByRole('link', { name: '문의2' });

  // when
  answered = true;
  await act(() => client.invalidateQueries({ queryKey: ['admin', 'inquiries'] }));

  // then
  await waitFor(() => expect(server.paths.at(-1)).toBe(OPEN));
  expect(await screen.findByRole('link', { name: '문의1' })).toBeInTheDocument();
});
