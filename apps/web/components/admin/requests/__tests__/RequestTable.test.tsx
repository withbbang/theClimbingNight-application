import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';

import { RequestTable } from '@/components/admin/requests/RequestTable';
import { ToastProvider } from '@/components/admin/Toast';
import { adminMembershipApi } from '@/lib/admin-membership-api';
import { networkError, timeoutError } from '@/lib/api-error';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { MembershipReviewItemResponse } from '@/types/api/membership';
import type { RosterCandidateResponse } from '@/types/api/roster';

const LIST_PATH = '/membership-requests?status=PENDING&page=0&size=50';

const roster = (id: number, over: Partial<RosterCandidateResponse> = {}) => ({
  id,
  somoimNickname: `명부${id}`,
  note: null,
  source: 'IMPORT' as const,
  ...over,
});

const request = (
  id: number,
  over: Partial<MembershipReviewItemResponse> = {},
): MembershipReviewItemResponse => ({
  id,
  user: { id: 100 + id, nickname: `신청${id}`, role: 'USER' },
  somoimNickname: `소모임${id}`,
  status: 'PENDING',
  rejectReason: null,
  createdAt: '2026-12-01T19:30:00+09:00',
  candidates: [],
  bulkApprovable: false,
  ...over,
});

const listOf = (items: MembershipReviewItemResponse[]): Reply =>
  ok({ items, page: 0, size: 50, totalElements: items.length, totalPages: 1 });

/** 처음에는 first, 다시 받으면 then. */
const firstThen = (first: Reply, then: Reply) => {
  let calls = 0;
  return () => (calls++ === 0 ? first : then);
};

const CRIMP = request(1, {
  user: { id: 101, nickname: '크림프장인', role: 'USER' },
  somoimNickname: '크림프',
  candidates: [roster(12, { somoimNickname: '크림프', note: '2024 가입' })],
  bulkApprovable: true,
});

function renderRequests() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MotionConfig skipAnimations>
          <RequestTable />
        </MotionConfig>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const choices = (name: string) => screen.getByRole('radiogroup', { name: `${name} 연결할 명부` });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('preselects the default choice and approves with it', async () => {
  // given
  const server = mockServer({
    [LIST_PATH]: firstThen(listOf([CRIMP]), listOf([])),
    'POST /membership-requests/1/approve': ok({}),
  });
  const user = userEvent.setup();
  renderRequests();

  // when
  await screen.findByText('크림프장인');
  expect(within(choices('크림프장인')).getByRole('radio', { name: /크림프/ })).toBeChecked();
  await user.click(screen.getByRole('button', { name: '크림프장인 승인' }));

  // then
  await waitFor(() =>
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({ rosterMemberId: 12 }),
  );
  expect(await screen.findByText('크림프장인님을 승인했어요')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('크림프장인')).not.toBeInTheDocument());
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it('requires a choice when candidates conflict', async () => {
  // given
  mockServer({
    [LIST_PATH]: listOf([
      request(2, {
        user: { id: 102, nickname: '슬랩요정', role: 'USER' },
        candidates: [roster(21), roster(22)],
      }),
    ]),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('슬랩요정');
  const approve = screen.getByRole('button', { name: '슬랩요정 승인' });
  expect(approve).toBeDisabled();

  // when
  await user.click(within(choices('슬랩요정')).getByRole('radio', { name: /명부22/ }));

  // then
  expect(approve).toBeEnabled();
});

it('approves as a new roster entry', async () => {
  // given
  const server = mockServer({
    [LIST_PATH]: listOf([CRIMP]),
    'POST /membership-requests/1/approve': ok({}),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(within(choices('크림프장인')).getByRole('radio', { name: /새 명부 항목/ }));
  await user.click(screen.getByRole('button', { name: '크림프장인 승인' }));

  // then
  await waitFor(() =>
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({ createNew: true }),
  );
});

it('finds another roster entry and approves with it', async () => {
  // given
  const searchPath = '/roster-members?q=%EC%8A%AC%EB%9E%A9&linked=false&page=0&size=20';
  const server = mockServer({
    [LIST_PATH]: listOf([CRIMP]),
    [searchPath]: ok({
      items: [{ ...roster(31, { somoimNickname: '슬랩장인', note: '예전 닉네임' }), userId: null }],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    }),
    'POST /membership-requests/1/approve': ok({}),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');
  await user.click(screen.getByRole('button', { name: '크림프장인 다른 명부 찾기' }));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  // when
  // userEvent는 끝날 때 진짜 setTimeout을 기다려 가짜 시계에서 멈추니 입력 이벤트를 직접 보낸다.
  fireEvent.change(screen.getByRole('searchbox', { name: '크림프장인 명부 검색' }), {
    target: { value: '슬랩' },
  });
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(server.paths).not.toContain(searchPath);
  await act(() => vi.advanceTimersByTimeAsync(1));
  await act(() => vi.advanceTimersByTimeAsync(50));
  vi.useRealTimers();

  // then
  expect(server.paths).toContain(searchPath);
  await user.click(await screen.findByRole('radio', { name: /슬랩장인/ }));
  await user.click(screen.getByRole('button', { name: '크림프장인 승인' }));
  await waitFor(() =>
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({ rosterMemberId: 31 }),
  );
});

it('requires a reason to reject and sends it trimmed', async () => {
  // given
  const server = mockServer({
    [LIST_PATH]: firstThen(listOf([CRIMP]), listOf([])),
    'POST /membership-requests/1/reject': ok({}),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(screen.getByRole('button', { name: '크림프장인 거절' }));

  // then
  const dialog = screen.getByRole('dialog', { name: '크림프장인의 신청을 거절할까요?' });
  expect(dialog).toHaveAccessibleDescription(/신청한 사람에게 사유가 보여요\./);
  const reason = within(dialog).getByRole('textbox', { name: '거절 사유' });
  const confirm = within(dialog).getByRole('button', { name: '거절' });
  expect(reason).toHaveFocus();
  expect(confirm).toBeDisabled();
  expect(reason).toHaveAttribute('maxLength', '200');
  await user.type(reason, '   ');
  expect(confirm).toBeDisabled();

  await user.clear(reason);
  await user.type(reason, '  사진이 달라요 ');
  await user.click(confirm);
  await waitFor(() =>
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({
      reason: '사진이 달라요',
    }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
});

it('drops the row after another admin already handled it', async () => {
  // given
  const server = mockServer({
    [LIST_PATH]: firstThen(listOf([CRIMP]), listOf([])),
    'POST /membership-requests/1/approve': fail(
      409,
      'MEMBERSHIP_REQUEST_ALREADY_REVIEWED',
      '이미 처리된 신청입니다.',
    ),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(screen.getByRole('button', { name: '크림프장인 승인' }));

  // then
  expect(await screen.findByRole('alert')).toHaveTextContent('이미 처리된 신청입니다.');
  await waitFor(() => expect(screen.queryByText('크림프장인')).not.toBeInTheDocument());
  expect(server.paths.filter((path) => path === LIST_PATH)).toHaveLength(2);
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it('bulk approves after confirming and reports both counts', async () => {
  // given
  const server = mockServer({
    [LIST_PATH]: firstThen(listOf([CRIMP, request(2), request(3)]), listOf([request(3)])),
    'POST /membership-requests/bulk-approve': ok({ approvedCount: 3, skippedCount: 2 }),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(screen.getByRole('button', { name: '일괄 승인' }));
  const dialog = screen.getByRole('dialog', { name: '일괄 승인할까요?' });
  expect(dialog).toHaveAccessibleDescription(
    '명부 후보가 하나로 정해진 신청을 모두 승인해요. 이 페이지에서 1건 포함돼요. 나머지는 그대로 남아요.',
  );
  expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
  await user.click(within(dialog).getByRole('button', { name: '모두 승인' }));

  // then
  expect(
    await screen.findByText(
      '3건을 승인했어요. 2건은 처리하지 못했어요. 다른 운영진이 먼저 처리했을 수 있어요.',
    ),
  ).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByText('크림프장인')).not.toBeInTheDocument();
});

it('omits the skipped sentence when nothing was skipped', async () => {
  // given
  mockServer({
    [LIST_PATH]: firstThen(listOf([CRIMP]), listOf([])),
    'POST /membership-requests/bulk-approve': ok({ approvedCount: 1, skippedCount: 0 }),
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(screen.getByRole('button', { name: '일괄 승인' }));
  await user.click(screen.getByRole('button', { name: '모두 승인' }));

  // then
  expect(await screen.findByText('1건을 승인했어요.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
});

it('warns that a timed-out bulk approval may still be running', async () => {
  // given
  mockServer({ [LIST_PATH]: listOf([CRIMP]) });
  vi.spyOn(adminMembershipApi, 'bulkApprove')
    .mockRejectedValueOnce(timeoutError())
    .mockRejectedValueOnce(networkError());
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');

  // when
  await user.click(screen.getByRole('button', { name: '일괄 승인' }));
  await user.click(screen.getByRole('button', { name: '모두 승인' }));

  // then
  expect(
    await screen.findByText('처리 중일 수 있어요. 잠시 뒤 목록을 새로고침해 주세요.'),
  ).toBeInTheDocument();

  // when
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: '일괄 승인' }));
  await user.click(screen.getByRole('button', { name: '모두 승인' }));

  // then
  expect(
    await screen.findByText(
      '처리됐는지 확인하지 못했어요. 연결을 확인하고 목록을 새로고침해 주세요.',
    ),
  ).toBeInTheDocument();
});

it('shows the empty state', async () => {
  // given
  mockServer({ [LIST_PATH]: listOf([]) });

  // when
  renderRequests();

  // then
  expect(
    await screen.findByText('기다리는 신청이 없어요 — 동호회원 인증을 신청하면 여기에 보여요.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '일괄 승인' })).not.toBeInTheDocument();
});

it('hides bulk approve until the new page arrives', async () => {
  // given
  const page = (items: MembershipReviewItemResponse[], index: number) =>
    ok({ items, page: index, size: 50, totalElements: 60, totalPages: 2 });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = mockServer({
    [LIST_PATH]: page([CRIMP], 0),
    '/membership-requests?status=PENDING&page=1&size=50': page([request(2), request(3)], 1),
  });
  const served = globalThis.fetch;
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('page=1')) {
      await gate;
    }
    return served(input, init);
  });
  const user = userEvent.setup();
  renderRequests();
  await screen.findByText('크림프장인');
  expect(screen.getByRole('button', { name: '일괄 승인' })).toBeInTheDocument();

  // when
  await user.click(screen.getByRole('button', { name: '다음' }));

  // then
  expect(screen.queryByRole('button', { name: '일괄 승인' })).not.toBeInTheDocument();
  release();
  await screen.findByText('신청2');
  expect(screen.getByRole('button', { name: '일괄 승인' })).toBeInTheDocument();
  expect(server.paths).toContain('/membership-requests?status=PENDING&page=1&size=50');
});
