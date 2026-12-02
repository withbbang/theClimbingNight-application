import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';

import { AdminsPage } from '@/components/admin/admins/AdminsPage';
import { member } from '@/components/admin/members/__tests__/fixtures';
import { ToastProvider } from '@/components/admin/Toast';
import { adminMemberApi } from '@/lib/admin-member-api';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { RoleChangeLogResponse } from '@/types/api/role-change';

const ADMINS_PATH = '/members?role=ADMIN&sort=nickname,asc&page=0&size=100';
const LOG_PATH = (page = 0) => `/role-changes?page=${page}&size=20`;

const ME = member(1, { nickname: '볼더왕', role: 'ADMIN' });
const OTHER = member(7, { nickname: '슬랩요정', role: 'ADMIN' });

const adminsReply = (items = [ME, OTHER]): Reply =>
  ok({ items, page: 0, size: 100, totalElements: items.length, totalPages: 1 });

const logOf = (
  items: RoleChangeLogResponse[],
  page = 0,
  totalPages = 1,
): Reply => ok({ items, page, size: 20, totalElements: items.length, totalPages });

const entry = (id: number, over: Partial<RoleChangeLogResponse> = {}): RoleChangeLogResponse => ({
  id,
  actorId: 1,
  actorNickname: '볼더왕',
  targetId: 7,
  targetNickname: '슬랩요정',
  fromRole: 'MEMBER',
  toRole: 'ADMIN',
  createdAt: '2026-11-24T19:30:00+09:00',
  ...over,
});

afterEach(() => vi.restoreAllMocks());

const ME_ROUTE = { '/users/me': ok({ id: 1, nickname: '볼더왕', role: 'ADMIN' }) };

function renderAdmins() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MotionConfig skipAnimations>
          <AdminsPage />
        </MotionConfig>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it('lists active admins and hides the demote button on my own row', async () => {
  // given
  mockServer({ ...ME_ROUTE, [ADMINS_PATH]: adminsReply(), [LOG_PATH()]: logOf([]) });

  // when
  renderAdmins();

  // then
  const other = (await screen.findByText('슬랩요정')).closest('tr') as HTMLElement;
  expect(within(other).getByRole('button', { name: '슬랩요정 운영진에서 내리기' })).toBeInTheDocument();
  const mine = screen.getByText('볼더왕').closest('tr') as HTMLElement;
  await waitFor(() => expect(within(mine).getByText('(나)')).toBeInTheDocument());
  expect(within(mine).queryByRole('button')).toBeNull();
  expect(screen.getByRole('link', { name: '회원 표 열기' })).toHaveAttribute(
    'href',
    '/admin/members?role=MEMBER',
  );
});

it('demotes after confirming and refetches both lists', async () => {
  // given
  let admins = adminsReply();
  let log = logOf([]);
  const server = mockServer({
    ...ME_ROUTE,
    [ADMINS_PATH]: () => admins,
    [LOG_PATH()]: () => log,
    'PUT /users/7/role': ok({ userId: 7, role: 'MEMBER' }),
  });
  const user = userEvent.setup();
  renderAdmins();
  await user.click(await screen.findByRole('button', { name: '슬랩요정 운영진에서 내리기' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText('슬랩요정을 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요.'),
  ).toBeInTheDocument();
  admins = adminsReply([ME]);
  log = logOf([entry(2, { fromRole: 'ADMIN', toRole: 'MEMBER' })]);

  // when
  await user.click(within(dialog).getByRole('button', { name: '내리기' }));

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('슬랩요정님을 동호회원으로 바꿨어요')).toBeInTheDocument();
  expect(server.calls.find((c) => c.method === 'PUT')).toMatchObject({
    path: '/users/7/role',
    body: { role: 'MEMBER' },
  });
  expect(server.paths.filter((p) => p === ADMINS_PATH)).toHaveLength(2);
  expect(server.paths.filter((p) => p === LOG_PATH())).toHaveLength(2);
  expect(screen.queryByRole('button', { name: '슬랩요정 운영진에서 내리기' })).toBeNull();
  const heading = screen.getByRole('heading', { name: '운영진 1명', level: 1 });
  expect(heading).toHaveFocus();
});

it('shows the last-admin refusal message and closes the dialog', async () => {
  // given
  mockServer({
    ...ME_ROUTE,
    [ADMINS_PATH]: adminsReply(),
    [LOG_PATH()]: logOf([]),
    'PUT /users/7/role': fail(409, 'USER_ROLE_LAST_ADMIN', '운영진이 한 명은 있어야 해요.'),
  });
  const user = userEvent.setup();
  renderAdmins();
  await user.click(await screen.findByRole('button', { name: '슬랩요정 운영진에서 내리기' }));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '내리기' }));

  // then
  expect(await screen.findByText('운영진이 한 명은 있어야 해요.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // 줄이 남았으니 연 버튼으로 초점이 돌아간다.
  expect(screen.getByRole('button', { name: '슬랩요정 운영진에서 내리기' })).toHaveFocus();
});

it('marks the row buttons busy while demoting', async () => {
  // given
  mockServer({ ...ME_ROUTE, [ADMINS_PATH]: adminsReply(), [LOG_PATH()]: logOf([]) });
  let finish: () => void = () => undefined;
  vi.spyOn(adminMemberApi, 'changeRole').mockReturnValue(
    new Promise((resolve) => (finish = () => resolve({ userId: 7, role: 'MEMBER' }))),
  );
  const user = userEvent.setup();
  renderAdmins();
  const row = await screen.findByRole('button', { name: '슬랩요정 운영진에서 내리기' });
  expect(row).not.toHaveAttribute('aria-disabled');
  await user.click(row);

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '내리기' }));

  // then
  expect(
    screen.getByRole('button', { name: '슬랩요정 운영진에서 내리기', hidden: true }),
  ).toHaveAttribute('aria-disabled', 'true');
  await act(async () => finish());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('shows role changes newest first with a placeholder for withdrawn users', async () => {
  // given
  mockServer({
    ...ME_ROUTE,
    [ADMINS_PATH]: adminsReply(),
    [LOG_PATH()]: logOf([
      entry(3, { targetNickname: null, fromRole: 'ADMIN', toRole: 'MEMBER' }),
      entry(2),
    ]),
  });

  // when
  renderAdmins();

  // then
  const table = await screen.findByRole('table', { name: '등급 변경 기록' });
  const rows = (await within(table).findAllByText(/님이/)).map((el) => el.closest('tr') as HTMLElement);
  expect(rows[0]).toHaveTextContent('볼더왕님이 탈퇴한 회원님을 운영진→동호회원');
  expect(rows[0]).toHaveTextContent('11월 24일(화) 19:30');
  expect(rows[1]).toHaveTextContent('볼더왕님이 슬랩요정님을 동호회원→운영진');
});

it('pages the role change log by 20', async () => {
  // given
  const server = mockServer({
    ...ME_ROUTE,
    [ADMINS_PATH]: adminsReply(),
    [LOG_PATH()]: logOf([entry(3)], 0, 2),
    [LOG_PATH(1)]: logOf([entry(2, { targetNickname: '홀드지기' })], 1, 2),
  });
  const user = userEvent.setup();
  renderAdmins();
  await screen.findByRole('table', { name: '등급 변경 기록' });

  // when
  await user.click(await screen.findByRole('button', { name: /다음/ }));

  // then
  expect(await screen.findByText('홀드지기')).toBeInTheDocument();
  expect(server.paths).toContain(LOG_PATH(1));
});
