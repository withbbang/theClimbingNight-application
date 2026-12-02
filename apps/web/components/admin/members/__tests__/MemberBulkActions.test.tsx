import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { MemberResponse } from '@/types/api/member';

import { member, membersPath, pageOf, renderMembers } from './fixtures';

const CRIMP = member(1, { nickname: '크림프장인' });
const SLAB = member(2, { nickname: '슬랩요정' });
const UNLINKED = member(3, { nickname: '새얼굴', rosterMemberId: null, somoimNickname: null });
const ADMIN_A = member(11, { nickname: '볼더왕', role: 'ADMIN' });
const ADMIN_B = member(12, { nickname: '슬랩요정', role: 'ADMIN' });
const ADMIN_C = member(13, { nickname: '홀드지기', role: 'ADMIN' });

async function showAndPick(
  rows: MemberResponse[],
  picks: string[],
  routes: Record<string, Reply | (() => Reply)> = {},
) {
  const server = mockServer({ [membersPath()]: pageOf(rows), ...routes });
  const user = userEvent.setup();
  const { client } = renderMembers();
  for (const name of picks) {
    const cell = await screen.findByText(name);
    await user.click(within(cell.closest('tr') as HTMLElement).getByRole('checkbox'));
  }
  const bar = screen.getByRole('region', { name: '고른 줄 작업' });
  return { server, user, bar, client };
}

const action = (bar: HTMLElement, name: string) => within(bar).getByRole('button', { name });

it('offers promotion only when every selected member is a linked MEMBER', async () => {
  // given
  const { user, bar } = await showAndPick([CRIMP, UNLINKED], ['크림프장인']);
  expect(action(bar, '운영진으로 승급')).toBeEnabled();
  expect(screen.queryByText('명부에 연결된 동호회원만 승급할 수 있어요')).toBeNull();

  // when
  await user.click(within(screen.getByRole('row', { name: /새얼굴/ })).getByRole('checkbox'));

  // then
  const promote = action(bar, '운영진으로 승급');
  expect(promote).toBeDisabled();
  const reason = within(bar).getByText('명부에 연결된 동호회원만 승급할 수 있어요');
  expect(reason).toBeVisible();
  expect(promote).toHaveAccessibleDescription('명부에 연결된 동호회원만 승급할 수 있어요');
});

it('offers demotion only when every selected member is an ADMIN', async () => {
  // given
  const { user, bar } = await showAndPick([ADMIN_A, CRIMP], ['볼더왕']);
  expect(action(bar, '운영진에서 내리기')).toBeEnabled();
  expect(action(bar, '운영진으로 승급')).toBeDisabled();

  // when
  await user.click(within(screen.getByRole('row', { name: /크림프장인/ })).getByRole('checkbox'));

  // then
  expect(action(bar, '운영진에서 내리기')).toBeDisabled();
});

it('offers revoke only when every selected member is a MEMBER', async () => {
  // given
  const { user, bar } = await showAndPick([CRIMP, UNLINKED, ADMIN_A], ['크림프장인', '새얼굴']);
  expect(action(bar, '자격 해제')).toBeEnabled();
  expect(action(bar, '운영진에서 내리기')).toBeDisabled();

  // when
  await user.click(within(screen.getByRole('row', { name: /볼더왕/ })).getByRole('checkbox'));

  // then
  expect(action(bar, '자격 해제')).toBeDisabled();
});

it('confirms with the names and the result before revoking', async () => {
  // given
  const { server, user, bar } = await showAndPick([CRIMP, SLAB], ['크림프장인', '슬랩요정'], {
    'DELETE /members/1': { status: 204 },
    'DELETE /members/2': { status: 204 },
  });

  // when
  await user.click(action(bar, '자격 해제'));

  // then
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAccessibleDescription(expect.stringContaining('크림프장인, 슬랩요정'));
  expect(dialog).toHaveAccessibleDescription(
    expect.stringContaining('일반회원이 되고 다가오는 벙 신청도 취소돼요. 참석 기록은 남아요.'),
  );
  expect(server.calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);

  // when
  await user.click(within(dialog).getByRole('button', { name: '자격 해제' }));

  // then
  await waitFor(() =>
    expect(
      server.calls.filter((call) => call.method === 'DELETE').map((call) => call.path),
    ).toEqual(['/members/1', '/members/2']),
  );
  expect(await screen.findByText('2명의 자격을 해제했어요')).toBeInTheDocument();
});

it('reports partial failures by name and refetches', async () => {
  // given
  const { server, user, bar } = await showAndPick(
    [ADMIN_A, ADMIN_B, ADMIN_C],
    ['볼더왕', '슬랩요정', '홀드지기'],
    {
      'PUT /users/11/role': ok({ userId: 11, role: 'MEMBER' }),
      'PUT /users/12/role': fail(409, 'USER_ROLE_LAST_ADMIN', '운영진이 한 명은 있어야 해요.'),
      'PUT /users/13/role': ok({ userId: 13, role: 'MEMBER' }),
    },
  );
  const listCalls = () => server.paths.filter((path) => path === membersPath()).length;
  const before = listCalls();

  // when
  await user.click(action(bar, '운영진에서 내리기'));
  // 조사는 마지막 이름을 따른다.
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    '볼더왕, 슬랩요정, 홀드지기를 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요.',
  );
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '내리기' }));

  // then
  expect(await screen.findByText('2명을 바꿨어요')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '슬랩요정: 운영진이 한 명은 있어야 해요.',
  );
  expect(
    server.calls.filter((call) => call.method === 'PUT').map((call) => [call.path, call.body]),
  ).toEqual([
    ['/users/11/role', { role: 'MEMBER' }],
    ['/users/12/role', { role: 'MEMBER' }],
    ['/users/13/role', { role: 'MEMBER' }],
  ]);
  expect(listCalls()).toBeGreaterThan(before);
  await waitFor(() => expect(screen.queryByRole('region', { name: '고른 줄 작업' })).toBeNull());
  expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
});

it('returns focus to the table heading after the rows disappear', async () => {
  // given
  let revoked = false;
  const { user, bar } = await showAndPick([CRIMP, SLAB, ADMIN_A], ['크림프장인', '슬랩요정'], {
    [membersPath()]: () => (revoked ? pageOf([ADMIN_A]) : pageOf([CRIMP, SLAB, ADMIN_A])),
    'DELETE /members/1': () => {
      revoked = true;
      return { status: 204 };
    },
    'DELETE /members/2': { status: 204 },
  });
  await user.click(action(bar, '자격 해제'));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '자격 해제' }));

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText('크림프장인')).toBeNull();
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('회원 1명');
});

it('marks the role change log stale after a promotion', async () => {
  // given
  const { user, bar, client } = await showAndPick([CRIMP], ['크림프장인'], {
    'PUT /users/1/role': ok({ userId: 1, role: 'ADMIN' }),
  });
  client.setQueryData(['admin', 'role-changes', 0], {
    items: [],
    page: 0,
    size: 20,
    totalElements: 0,
    totalPages: 0,
  });

  // when
  await user.click(action(bar, '운영진으로 승급'));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '승급' }));

  // then
  expect(await screen.findByText('1명을 바꿨어요')).toBeInTheDocument();
  expect(client.getQueryState(['admin', 'role-changes', 0])?.isInvalidated).toBe(true);
});

it('stops at a 401 and says so once instead of by name', async () => {
  // given
  const expired = fail(401, 'AUTH_REQUIRED', '로그인이 필요해요.');
  const { server, user, bar } = await showAndPick(
    [ADMIN_A, ADMIN_B, ADMIN_C],
    ['볼더왕', '슬랩요정', '홀드지기'],
    {
      'PUT /users/11/role': ok({ userId: 11, role: 'MEMBER' }),
      'PUT /users/12/role': expired,
      'PUT /users/13/role': expired,
    },
  );

  // when
  await user.click(action(bar, '운영진에서 내리기'));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '내리기' }));

  // then
  expect(await screen.findByText('1명을 바꿨어요')).toBeInTheDocument();
  const alerts = await screen.findAllByRole('alert');
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).not.toHaveTextContent('슬랩요정');
  expect(server.calls.filter((call) => call.method === 'PUT').map((call) => call.path)).toEqual([
    '/users/11/role',
    '/users/12/role',
  ]);
});

it('names the first three failures and counts the rest in one line', async () => {
  // given
  const admins = [11, 12, 13, 14].map((id) => member(id, { nickname: `운영${id}`, role: 'ADMIN' }));
  const down = fail(500, 'COMMON_INTERNAL', '잠시 후 다시 시도해 주세요.');
  const { user, bar } = await showAndPick(
    admins,
    admins.map((a) => a.nickname),
    Object.fromEntries(admins.map((a) => [`PUT /users/${a.userId}/role`, down])),
  );

  // when
  await user.click(action(bar, '운영진에서 내리기'));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '내리기' }));

  // then
  expect(await screen.findByText('그 밖에 1명도 하지 못했어요.')).toBeInTheDocument();
  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(4);
  expect(screen.getByText('운영11: 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  expect(screen.getByText('운영13: 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  expect(screen.queryByText('운영14: 잠시 후 다시 시도해 주세요.')).toBeNull();
});
