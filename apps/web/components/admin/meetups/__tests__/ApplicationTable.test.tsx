import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { ToastProvider } from '@/components/admin/Toast';
import { fail, mockServer, ok } from '@/test-utils/server';

import { TableHarness, application, holdFetch } from './detail-fixtures';

const posts = (server: { calls: { method: string; path: string }[] }) =>
  server.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);

it('groups confirmed, waitlisted and canceled', async () => {
  // given
  mockServer({
    '/meetups/7/applications': ok([
      application(31),
      application(32),
      application(33, { status: 'WAITLISTED' }),
      application(34, { status: 'CANCELED', canceledAt: '2099-12-02T00:00:00Z' }),
      application(35, { status: 'REMOVED', canceledAt: '2099-12-02T00:00:00Z' }),
    ]),
  });

  // when
  renderAdmin(<TableHarness stage="UPCOMING" />);

  // then
  await screen.findByText('소모임31');
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    '확정 2',
    '대기 1',
    '취소·내보냄 2',
  ]);
  const confirmed = screen.getByRole('table', { name: '확정 신청자' });
  expect(
    within(confirmed)
      .getAllByText(/^소모임\d+$/)
      .map((el) => el.textContent),
  ).toEqual(['소모임31', '소모임32']);
  const canceled = screen.getByRole('table', { name: '취소·내보냄 신청자' });
  expect(
    within(canceled)
      .getAllByText(/^소모임\d+$/)
      .map((el) => el.textContent),
  ).toEqual(['소모임34', '소모임35']);
});

it('shows penalty history and late cancel', async () => {
  // given
  mockServer({
    '/meetups/7/applications': ok([
      application(31, { penaltyTotal: 2, penaltyRecent: 1 }),
      application(32, {
        status: 'CANCELED',
        canceledAt: '2099-12-04T00:00:00Z',
        lateCancel: true,
        cancelReason: '몸살',
      }),
      application(33, { status: 'REMOVED', canceledAt: '2099-12-04T00:00:00Z' }),
    ]),
  });

  // when
  renderAdmin(<TableHarness stage="UPCOMING" />);

  // then
  expect(
    await screen.findByRole('link', { name: '블랙리스트 2회 (최근 3개월 1회)' }),
  ).toHaveAttribute('href', '/admin/penalties/131');
  expect(screen.getByText('늦은 취소')).toHaveClass('text-danger');
  expect(screen.getByText('사유: 몸살')).toBeInTheDocument();
  expect(screen.getByText('내보냄')).toBeInTheDocument();
});

it('removes after confirming', async () => {
  // given
  const server = mockServer({
    '/meetups/7': ok(null),
    '/meetups/7/applications': ok([
      application(31),
      application(32, { status: 'WAITLISTED' }),
      application(33, { status: 'CANCELED', canceledAt: '2099-12-02T00:00:00Z' }),
    ]),
    'POST /meetup-applications/31/remove': { status: 204 },
  });
  const ended = renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('소모임31');
  expect(screen.queryByRole('button', { name: /내보내기/ })).not.toBeInTheDocument();
  ended.unmount();

  renderAdmin(<TableHarness stage="UPCOMING" />);
  await screen.findByText('소모임31');
  expect(screen.getByRole('button', { name: '소모임32 내보내기' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '소모임33 내보내기' })).not.toBeInTheDocument();

  // when
  await userEvent.click(screen.getByRole('button', { name: '소모임31 내보내기' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText('소모임31 — 내보내면 이 벙에 다시 신청할 수 없어요.'),
  ).toBeInTheDocument();
  expect(posts(server)).toEqual([]);
  await userEvent.click(within(dialog).getByRole('button', { name: '내보내기 확정' }));

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(posts(server)).toEqual(['POST /meetup-applications/31/remove']);
});

it('records a late cancel once', async () => {
  // given
  const late = { status: 'CANCELED' as const, canceledAt: '2099-12-04T00:00:00Z', lateCancel: true };
  let reply = { status: 201, body: { success: true, data: null } };
  const server = mockServer({
    '/meetups/7': ok(null),
    '/meetups/7/applications': ok([
      application(31, late),
      application(32, { ...late, lateCancelPenalized: true }),
    ]),
    'POST /meetup-applications/31/penalties': () => reply,
  });
  const canceled = renderAdmin(<TableHarness stage="CANCELED" />);
  await screen.findByText('소모임31');
  expect(screen.queryByRole('button', { name: /블랙리스트에 기록$/ })).not.toBeInTheDocument();
  canceled.unmount();

  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('소모임31');
  expect(screen.getByText('블랙리스트에 기록했어요')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '소모임32 블랙리스트에 기록' }),
  ).not.toBeInTheDocument();

  // when
  await userEvent.click(screen.getByRole('button', { name: '소모임31 블랙리스트에 기록' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText('소모임31 — 늦은 취소로 블랙리스트에 1회 기록돼요.'),
  ).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: '기록 확정' }));

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(posts(server)).toEqual(['POST /meetup-applications/31/penalties']);

  // given: 다른 운영진이 먼저 기록했다
  reply = fail(409, 'PENALTY_ALREADY_EXISTS', '이미 블랙리스트에 기록한 신청이에요.') as typeof reply;

  // when
  await userEvent.click(screen.getByRole('button', { name: '소모임31 블랙리스트에 기록' }));
  await userEvent.click(screen.getByRole('button', { name: '기록 확정' }));

  // then: 앱처럼 누구의 일인지 붙인다
  expect(
    await screen.findByText('소모임31: 이미 블랙리스트에 기록한 신청이에요.'),
  ).toBeInTheDocument();
});

it('keeps the dialog copy while it closes', async () => {
  // given: 닫히는 움직임을 끄지 않는다
  mockServer({ '/meetups/7/applications': ok([application(31)]) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TableHarness stage="UPCOMING" />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: '소모임31 내보내기' }));
  const dialog = screen.getByRole('dialog');

  // when
  await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

  // then: 사라지는 동안에도 문구가 그대로다
  expect(dialog).toBeInTheDocument();
  expect(dialog).toHaveTextContent('소모임31 — 내보내면 이 벙에 다시 신청할 수 없어요.');
  expect(within(dialog).getByRole('button', { name: '내보내기 확정' })).toBeInTheDocument();
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
});

it('corrects one attendance and confirms no-show', async () => {
  // given
  const server = mockServer({
    '/meetups/7': ok(null),
    '/meetups/7/applications': ok([
      application(31, { attendanceId: 55, attendanceResult: 'ATTENDED' }),
    ]),
    'PUT /attendances/55': ok(null),
  });
  renderAdmin(<TableHarness stage="ENDED" />);
  const group = await screen.findByRole('group', { name: '소모임31 참석 결과' });
  expect(within(group).getByRole('button', { name: '참석' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // when: 불참은 바로 보낸다
  await userEvent.click(within(group).getByRole('button', { name: '불참' }));

  // then
  await waitFor(() => expect(posts(server)).toEqual(['PUT /attendances/55']));
  expect(server.calls.find((c) => c.method === 'PUT')?.body).toEqual({ result: 'EXCUSED' });

  // when: 노쇼는 묻는다
  await waitFor(() =>
    expect(within(group).getByRole('button', { name: '노쇼' })).not.toHaveAttribute(
      'aria-disabled',
    ),
  );
  await userEvent.click(within(group).getByRole('button', { name: '노쇼' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('소모임31 — 블랙리스트에 1회 기록돼요.')).toBeInTheDocument();
  expect(posts(server)).toHaveLength(1);
  await userEvent.click(within(dialog).getByRole('button', { name: '노쇼 확정' }));

  // then
  await waitFor(() => expect(posts(server)).toHaveLength(2));
  expect(server.calls.filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({
    result: 'NO_SHOW',
  });
});

it('says attendance is being prepared', async () => {
  // given
  mockServer({ '/meetups/7/applications': ok([application(31)]) });

  // when
  renderAdmin(<TableHarness stage="ENDED" />);

  // then
  expect(await screen.findByText('참석 기록을 준비하고 있어요')).toBeInTheDocument();
});

it('runs one action per row at a time', async () => {
  // given
  mockServer({
    '/meetups/7': ok(null),
    '/meetups/7/applications': ok([
      application(31, { attendanceId: 55, attendanceResult: 'ATTENDED' }),
      application(32, { attendanceId: 56, attendanceResult: 'ATTENDED' }),
    ]),
  });
  const held = holdFetch('/attendances/55');
  renderAdmin(<TableHarness stage="ENDED" />);
  const first = await screen.findByRole('group', { name: '소모임31 참석 결과' });
  const second = screen.getByRole('group', { name: '소모임32 참석 결과' });

  // when
  await userEvent.click(within(first).getByRole('button', { name: '불참' }));

  // then: 보내는 줄은 막히고 고른 값이 먼저 보인다
  for (const button of within(first).getAllByRole('button')) {
    expect(button).toHaveAttribute('aria-disabled', 'true');
  }
  expect(within(first).getByRole('button', { name: '불참' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const button of within(second).getAllByRole('button')) {
    expect(button).not.toHaveAttribute('aria-disabled');
  }
  await userEvent.click(within(first).getByRole('button', { name: '참석' }));
  expect(
    (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([input]) =>
      String(input).includes('/attendances/55'),
    ),
  ).toHaveLength(1);

  held.release();
  await waitFor(() =>
    expect(within(first).getByRole('button', { name: '참석' })).not.toHaveAttribute(
      'aria-disabled',
    ),
  );
});
