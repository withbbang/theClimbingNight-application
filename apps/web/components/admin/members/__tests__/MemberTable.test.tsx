import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockServer } from '@/test-utils/server';

import { member, membersPath, pageOf, renderMembers } from './fixtures';

afterEach(() => vi.useRealTimers());

const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

const pickedCount = () =>
  screen
    .queryAllByRole('checkbox', { checked: true })
    .filter((box) => !box.hasAttribute('aria-label')).length;

it('requests the quarter by default, sorted by nickname, 50 per page', async () => {
  // given
  const server = mockServer({ [membersPath()]: pageOf([member(1)]) });

  // when
  renderMembers();

  // then
  expect(await screen.findByRole('heading', { level: 1, name: '회원 1명' })).toBeInTheDocument();
  expect(server.paths[0]).toBe('/members?q=&period=QUARTER&sort=nickname%2Casc&page=0&size=50');
  expect(
    within(screen.getByRole('group', { name: '기간' })).getByRole('button', { name: '분기' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

it('shows attendance as "68.8% 11/16" and a dash when there is no record', async () => {
  // given
  mockServer({
    [membersPath()]: pageOf([
      member(1, { nickname: '크림프장인', attendance: { attended: 11, total: 16, rate: 68.75 } }),
      member(2, { nickname: '슬랩요정', attendance: { attended: 0, total: 0, rate: null } }),
    ]),
  });

  // when
  renderMembers();

  // then
  await screen.findByText('크림프장인');
  expect(rowOf('크림프장인')).toHaveTextContent('68.8% 11/16');
  expect(within(rowOf('슬랩요정')).getByText('—')).toBeInTheDocument();
});

it('marks a recent penalty with the danger badge', async () => {
  // given
  mockServer({
    [membersPath()]: pageOf([
      member(1, { nickname: '크림프장인', penalties: { total: 4, recent: 2 } }),
      member(2, { nickname: '슬랩요정', penalties: { total: 3, recent: 0 } }),
    ]),
  });

  // when
  renderMembers();

  // then
  await screen.findByText('크림프장인');
  expect(rowOf('크림프장인')).toHaveTextContent('4 / 2');
  const flagged = within(rowOf('크림프장인')).getByRole('link', {
    name: '블랙리스트 전체 4건, 최근 3개월 2건',
  });
  expect(flagged).toHaveAttribute('href', '/admin/penalties/101');
  expect(within(flagged).getByText('2')).toHaveClass('bg-danger');
  const quiet = within(rowOf('슬랩요정')).getByRole('link', {
    name: '블랙리스트 전체 3건, 최근 3개월 0건',
  });
  expect(quiet.querySelector('.bg-danger')).toBeNull();
});

it('shows "명부 없음" when the member has no roster link', async () => {
  // given
  mockServer({
    [membersPath()]: pageOf([
      member(1, {
        nickname: '새운영진',
        role: 'ADMIN',
        rosterMemberId: null,
        somoimNickname: null,
      }),
    ]),
  });

  // when
  renderMembers();

  // then
  await screen.findByText('새운영진');
  const row = rowOf('새운영진');
  expect(row).toHaveTextContent('명부 없음');
  expect(row).toHaveTextContent('운영진');
  expect(within(row).queryByRole('link')).toBeNull();
});

it('debounces search by 300ms and resets page and selection', async () => {
  // given
  const server = mockServer({
    [membersPath()]: pageOf([member(1)], 0, 2),
    [membersPath({ page: 1 })]: pageOf([member(51, { nickname: '크림프장인' })], 1, 2),
    [membersPath({ q: '크림' })]: pageOf([member(51, { nickname: '크림프장인' })]),
  });
  renderMembers();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: '다음' }));
  await user.click(
    within(await screen.findByRole('row', { name: /크림프장인/ })).getByRole('checkbox'),
  );
  expect(pickedCount()).toBe(1);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const before = server.calls.length;

  // when
  // userEvent는 끝날 때 진짜 setTimeout을 기다려 가짜 시계에서 멈추니 입력 이벤트를 직접 보낸다.
  const search = screen.getByRole('searchbox', { name: '닉네임 검색' });
  fireEvent.change(search, { target: { value: '크' } });
  await act(() => vi.advanceTimersByTimeAsync(200));
  fireEvent.change(search, { target: { value: '크림' } });
  await act(() => vi.advanceTimersByTimeAsync(299));

  // then
  expect(server.calls.length).toBe(before);
  await act(() => vi.advanceTimersByTimeAsync(1));
  await act(() => vi.advanceTimersByTimeAsync(50));
  expect(server.paths.at(-1)).toBe(
    '/members?q=%ED%81%AC%EB%A6%BC&period=QUARTER&sort=nickname%2Casc&page=0&size=50',
  );
  expect(pickedCount()).toBe(0);
});

it('resets page and selection when period, role or sort changes', async () => {
  // given
  const server = mockServer({
    [membersPath()]: pageOf([member(1)], 0, 2),
    [membersPath({ page: 1 })]: pageOf([member(51)], 1, 2),
    [membersPath({ period: 'YEAR' })]: pageOf([member(1)], 0, 2),
    [membersPath({ period: 'YEAR', page: 1 })]: pageOf([member(51)], 1, 2),
    [membersPath({ period: 'YEAR', role: 'ADMIN' })]: pageOf([member(2)], 0, 2),
    [membersPath({ period: 'YEAR', role: 'ADMIN', page: 1 })]: pageOf([member(52)], 1, 2),
    [membersPath({ period: 'YEAR', role: 'ADMIN', sort: 'joinedAt,asc' })]: pageOf([member(3)]),
  });
  const user = userEvent.setup();
  renderMembers();

  async function onSecondPageWithPick(nickname: string) {
    await user.click(await screen.findByRole('button', { name: '다음' }));
    await user.click(
      within(await screen.findByRole('row', { name: new RegExp(nickname) })).getByRole('checkbox'),
    );
    expect(pickedCount()).toBe(1);
  }

  // when: 기간
  await onSecondPageWithPick('회원51');
  await user.click(
    within(screen.getByRole('group', { name: '기간' })).getByRole('button', { name: '올해' }),
  );

  // then
  expect(await screen.findByText('회원1')).toBeInTheDocument();
  expect(server.paths.at(-1)).toBe(membersPath({ period: 'YEAR' }));
  expect(pickedCount()).toBe(0);

  // when: 등급
  await onSecondPageWithPick('회원51');
  await user.click(
    within(screen.getByRole('group', { name: '등급' })).getByRole('button', { name: '운영진' }),
  );

  // then
  expect(await screen.findByText('회원2')).toBeInTheDocument();
  expect(server.paths.at(-1)).toBe(membersPath({ period: 'YEAR', role: 'ADMIN' }));
  expect(pickedCount()).toBe(0);

  // when: 정렬
  await onSecondPageWithPick('회원52');
  await user.click(screen.getByRole('button', { name: '가입' }));

  // then
  expect(await screen.findByText('회원3')).toBeInTheDocument();
  expect(server.paths.at(-1)).toBe(
    membersPath({ period: 'YEAR', role: 'ADMIN', sort: 'joinedAt,asc' }),
  );
  expect(pickedCount()).toBe(0);
});

it('sorts by attendance when the header is clicked, then flips direction', async () => {
  // given
  const server = mockServer({
    [membersPath()]: pageOf([member(1)]),
    [membersPath({ sort: 'attendanceRate,asc' })]: pageOf([member(2)]),
    [membersPath({ sort: 'attendanceRate,desc' })]: pageOf([member(3)]),
  });
  const user = userEvent.setup();
  renderMembers();
  await screen.findByText('회원1');

  // when
  await user.click(screen.getByRole('button', { name: '참석률' }));
  await screen.findByText('회원2');
  await user.click(screen.getByRole('button', { name: '참석률' }));

  // then
  expect(await screen.findByText('회원3')).toBeInTheDocument();
  expect(server.paths.slice(-2)).toEqual([
    '/members?q=&period=QUARTER&sort=attendanceRate%2Casc&page=0&size=50',
    '/members?q=&period=QUARTER&sort=attendanceRate%2Cdesc&page=0&size=50',
  ]);
  expect(screen.getByRole('columnheader', { name: /참석률/ })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
});

it('shows the next step when nobody matches', async () => {
  // given
  mockServer({ [membersPath()]: pageOf([]) });

  // when
  renderMembers();

  // then
  expect(
    await screen.findByText('찾는 회원이 없어요 — 앱 닉네임이나 소모임 닉네임으로 찾을 수 있어요.'),
  ).toBeInTheDocument();
});

it('starts with the role given by the link', async () => {
  // given
  const server = mockServer({ [membersPath({ role: 'MEMBER' })]: pageOf([member(1)]) });

  // when
  renderMembers('MEMBER');

  // then
  expect(await screen.findByText('회원1')).toBeInTheDocument();
  expect(server.paths).toEqual([membersPath({ role: 'MEMBER' })]);
  expect(screen.getByRole('button', { name: '동호회원' })).toHaveAttribute('aria-pressed', 'true');
});

it('disables row checkboxes while the new list is pending, then enables them', async () => {
  // given
  mockServer({
    [membersPath()]: pageOf([member(1)]),
    [membersPath({ period: 'YEAR' })]: pageOf([member(2, { nickname: '슬랩요정' })]),
  });
  const served = globalThis.fetch;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('period=YEAR')) {
      await gate;
    }
    return served(input, init);
  });
  const user = userEvent.setup();
  renderMembers();
  await screen.findByText('회원1');
  await user.click(within(rowOf('회원1')).getByRole('checkbox'));
  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toBeInTheDocument();

  // when
  await user.click(
    within(screen.getByRole('group', { name: '기간' })).getByRole('button', { name: '올해' }),
  );

  // then
  const boxes = () => screen.getAllByRole('checkbox');
  await waitFor(() => expect(boxes().every((box) => box.hasAttribute('disabled'))).toBe(true));
  expect(screen.queryByRole('region', { name: '고른 줄 작업' })).toBeNull();
  release();
  await screen.findByText('슬랩요정');
  await waitFor(() => expect(boxes().every((box) => !box.hasAttribute('disabled'))).toBe(true));
});

it('sorts by recent penalties from the second penalty sort button', async () => {
  // given
  const server = mockServer({
    [membersPath()]: pageOf([member(1)]),
    [membersPath({ sort: 'penaltyRecent,asc' })]: pageOf([member(1)]),
  });
  const user = userEvent.setup();
  renderMembers();
  await screen.findByText('회원1');

  // when
  await user.click(screen.getByRole('button', { name: '블랙리스트 최근 정렬' }));

  // then
  await waitFor(() =>
    expect(server.paths.at(-1)).toBe(
      '/members?q=&period=QUARTER&sort=penaltyRecent%2Casc&page=0&size=50',
    ),
  );
  expect(screen.getByRole('columnheader', { name: /블랙리스트/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
});

it('goes back a page when the last page empties', async () => {
  // given
  let revoked = false;
  const server = mockServer({
    [membersPath()]: pageOf([member(1)], 0, 2),
    [membersPath({ page: 1 })]: () =>
      revoked ? pageOf([], 1, 1) : pageOf([member(51, { nickname: '크림프장인' })], 1, 2),
    'DELETE /members/51': () => {
      revoked = true;
      return { status: 204 };
    },
  });
  const user = userEvent.setup();
  renderMembers();
  await user.click(await screen.findByRole('button', { name: '다음' }));
  await user.click(
    within(await screen.findByRole('row', { name: /크림프장인/ })).getByRole('checkbox'),
  );

  // when
  await user.click(screen.getByRole('button', { name: '자격 해제' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '자격 해제' }));

  // then
  await waitFor(() => expect(server.paths.at(-1)).toBe(membersPath({ page: 0 })));
});
