import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PenaltyDetail } from '@/components/admin/penalties/PenaltyDetail';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { formatDate } from '@/lib/kst';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { PenaltyResponse, RosterPenaltiesResponse } from '@/types/api/penalty';

const PATH = '/roster-members/7/penalties';

const penalty = (id: number, over: Partial<PenaltyResponse> = {}): PenaltyResponse => ({
  id,
  meetupId: 50 + id,
  meetupTitle: `벙${id}`,
  meetupStartsAt: '2026-11-20T19:00:00+09:00',
  type: 'LATE_CANCEL',
  active: true,
  revokeReason: null,
  ...over,
});

const rosterOf = (penalties: PenaltyResponse[]): Reply =>
  ok({
    rosterMemberId: 7,
    somoimNickname: '크림프',
    totalCount: penalties.filter((p) => p.active).length,
    recentCount: penalties.filter((p) => p.active).length,
    penalties,
  } satisfies RosterPenaltiesResponse);

/** 처음에는 first, 다시 받으면 then. */
const firstThen = (first: Reply, then: Reply) => {
  let calls = 0;
  return () => (calls++ === 0 ? first : then);
};

it('shows each record with meetup, kind and state', async () => {
  // given
  mockServer({
    [PATH]: rosterOf([
      penalty(1),
      penalty(2, { type: 'NO_SHOW', active: false, revokeReason: '현장 확인' }),
    ]),
  });

  // when
  renderAdmin(<PenaltyDetail rosterId={7} />);

  // then
  expect(await screen.findByRole('heading', { level: 1, name: '크림프' })).toBeInTheDocument();
  const first = screen.getByText('벙1').closest('li') as HTMLElement;
  expect(within(first).getByText(/늦은 취소/)).toBeInTheDocument();
  expect(within(first).getByText(new RegExp(formatDate('2026-11-20T19:00:00+09:00')))).toBeInTheDocument();
  const second = screen.getByText('벙2').closest('li') as HTMLElement;
  expect(within(second).getByText(/노쇼/)).toBeInTheDocument();
  expect(within(second).getByText('취소됨 · 현장 확인')).toBeInTheDocument();
  expect(second).toHaveClass('opacity-60');
  expect(within(second).queryByRole('button')).toBeNull();
});

it('revokes with a required reason', async () => {
  // given
  const server = mockServer({
    [PATH]: firstThen(
      rosterOf([penalty(1)]),
      rosterOf([penalty(1, { active: false, revokeReason: '현장 확인' })]),
    ),
    'POST /penalties/1/revoke': ok({}),
  });
  const user = userEvent.setup();
  renderAdmin(<PenaltyDetail rosterId={7} />);
  await user.click(await screen.findByRole('button', { name: '벙1 기록 취소' }));

  // when
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText(
      "크림프님의 '벙1' 기록을 취소해요. 취소한 기록은 횟수에서 빠지고, 본인에게 사유가 보여요.",
    ),
  ).toBeInTheDocument();
  const confirm = within(dialog).getByRole('button', { name: '기록 취소 확정' });
  expect(confirm).toBeDisabled();
  await user.type(within(dialog).getByRole('textbox', { name: '취소 사유' }), '  현장 확인 ');
  await user.click(confirm);

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const post = server.calls.find((call) => call.method === 'POST');
  expect(JSON.stringify(post?.body)).toBe('{"reason":"현장 확인"}');
  expect(server.calls.filter((call) => call.path === PATH)).toHaveLength(2);
  expect(screen.getByText('취소됨 · 현장 확인')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: '크림프' })).toHaveFocus();
});

it('shows the already-revoked message and closes once the record is gone', async () => {
  // given
  mockServer({
    [PATH]: firstThen(
      rosterOf([penalty(1)]),
      rosterOf([penalty(1, { active: false, revokeReason: '다른 운영진' })]),
    ),
    'POST /penalties/1/revoke': fail(
      409,
      'PENALTY_ALREADY_REVOKED',
      '이미 취소된 블랙리스트 기록입니다.',
    ),
  });
  const user = userEvent.setup();
  renderAdmin(<PenaltyDetail rosterId={7} />);
  await user.click(await screen.findByRole('button', { name: '벙1 기록 취소' }));

  // when
  await user.type(screen.getByRole('textbox', { name: '취소 사유' }), '사유');
  await user.click(screen.getByRole('button', { name: '기록 취소 확정' }));

  // then
  expect(await screen.findByText('이미 취소된 블랙리스트 기록입니다.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { level: 1, name: '크림프' })).toHaveFocus();
});

it('keeps the dialog and the reason when the record is still active after a failure', async () => {
  // given
  mockServer({
    [PATH]: rosterOf([penalty(1)]),
    'POST /penalties/1/revoke': fail(500, 'COMMON_INTERNAL', '잠시 후 다시 시도해 주세요.'),
  });
  const user = userEvent.setup();
  renderAdmin(<PenaltyDetail rosterId={7} />);
  await user.click(await screen.findByRole('button', { name: '벙1 기록 취소' }));

  // when
  await user.type(screen.getByRole('textbox', { name: '취소 사유' }), '사유');
  await user.click(screen.getByRole('button', { name: '기록 취소 확정' }));

  // then
  expect(await screen.findByText('잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '취소 사유' })).toHaveValue('사유');
});

it('keeps the second record from opening a dialog while the first revoke is still running', async () => {
  // given
  const server = mockServer({
    [PATH]: firstThen(
      rosterOf([penalty(1), penalty(2)]),
      rosterOf([penalty(1, { active: false, revokeReason: '사유' }), penalty(2)]),
    ),
    'POST /penalties/1/revoke': ok(null),
  });
  const served = globalThis.fetch;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      await gate;
    }
    return served(input, init);
  });
  const user = userEvent.setup();
  renderAdmin(<PenaltyDetail rosterId={7} />);
  await user.click(await screen.findByRole('button', { name: '벙1 기록 취소' }));
  await user.type(screen.getByRole('textbox', { name: '취소 사유' }), '사유');
  await user.click(screen.getByRole('button', { name: '기록 취소 확정' }));
  // 처리 중에도 Esc로 닫을 수 있다.
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  // when
  const other = screen.getByRole('button', { name: '벙2 기록 취소' });
  expect(other).toHaveAttribute('aria-disabled', 'true');
  await user.click(other);

  // then
  expect(screen.queryByRole('dialog')).toBeNull();
  release();
  await waitFor(() => expect(server.calls.filter((c) => c.path === PATH)).toHaveLength(2));
  await screen.findByText('취소됨 · 사유');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: '벙2 기록 취소' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

it('shows the empty message when there are no records', async () => {
  // given
  mockServer({ [PATH]: rosterOf([]) });

  // when
  renderAdmin(<PenaltyDetail rosterId={7} />);

  // then
  expect(await screen.findByText('기록이 없어요')).toBeInTheDocument();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByRole('button', { name: /기록 취소/ })).toBeNull();
});

it('lists only cancelled records without any cancel button when all are revoked', async () => {
  // given
  mockServer({
    [PATH]: rosterOf([
      penalty(1, { active: false, revokeReason: '현장 확인' }),
      penalty(2, { active: false, revokeReason: null }),
    ]),
  });

  // when
  renderAdmin(<PenaltyDetail rosterId={7} />);

  // then
  expect(await screen.findByText('취소됨 · 현장 확인')).toBeInTheDocument();
  expect(screen.getByText('취소됨')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /기록 취소/ })).toBeNull();
  expect(screen.getByText(/누적/)).toHaveTextContent('누적 0회, 최근 3개월 0회');
});

describe('not found', () => {
  const message = '명부에서 찾을 수 없어요';

  it('shows not found for an invalid roster id without a request', () => {
    // given
    const server = mockServer({});

    // when
    renderAdmin(<PenaltyDetail rosterId={null} />);

    // then
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(
      screen.getByText('주소가 잘못됐거나 명부에 없는 사람이에요.'),
    ).toBeInTheDocument();
    expect(server.calls).toHaveLength(0);
  });

  it('shows not found for an unknown roster id after the response', async () => {
    // given
    mockServer({ [PATH]: fail(404, 'COMMON_NOT_FOUND', '없음') });

    // when
    renderAdmin(<PenaltyDetail rosterId={7} />);

    // then
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '블랙리스트로' })).toHaveAttribute(
      'href',
      '/admin/penalties',
    );
  });
});
