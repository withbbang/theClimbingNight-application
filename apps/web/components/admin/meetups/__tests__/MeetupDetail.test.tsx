import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MeetupDetail } from '@/components/admin/meetups/MeetupDetail';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { parseId } from '@/lib/parse-id';
import { fail, mockServer, ok } from '@/test-utils/server';

import { application, detail, meetup } from './detail-fixtures';

const BEFORE = new Date('2099-12-01T00:00:00Z');
const AFTER = new Date('2099-12-06T00:00:00Z');

const gets = (server: { calls: { method: string; path: string }[] }, path: string) =>
  server.calls.filter((c) => c.method === 'GET' && c.path === path).length;

it('shows the meetup and actions for its stage', async () => {
  // given: 시작 전
  mockServer({ '/meetups/7': detail(), '/meetups/7/applications': ok([]) });
  const first = renderAdmin(<MeetupDetail meetupId={7} now={BEFORE} />);

  // then
  expect(await screen.findByRole('heading', { level: 1, name: '금요 벙' })).toBeInTheDocument();
  expect(screen.getByText('클라이밍장')).toBeInTheDocument();
  expect(screen.getByText('시작 24시간 전')).toBeInTheDocument();
  expect(screen.getByText(/첫 줄\s+둘째 줄/)).toHaveClass('whitespace-pre-wrap');
  expect(screen.getByRole('link', { name: '수정' })).toHaveAttribute(
    'href',
    '/admin/meetups/7/edit',
  );
  expect(screen.getByRole('link', { name: '복제' })).toHaveAttribute(
    'href',
    '/admin/meetups/7/copy',
  );
  expect(screen.getByRole('button', { name: '벙 취소' })).toBeInTheDocument();
  first.unmount();

  // given: 가져온 벙(정원 없음)은 복제할 수 없다
  mockServer({ '/meetups/7': detail({ capacity: null }), '/meetups/7/applications': ok([]) });
  const imported = renderAdmin(<MeetupDetail meetupId={7} now={BEFORE} />);
  expect(await screen.findByRole('link', { name: '수정' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '복제' })).not.toBeInTheDocument();
  imported.unmount();

  // given: 끝난 벙
  mockServer({ '/meetups/7': detail(), '/meetups/7/applications': ok([]) });
  const ended = renderAdmin(<MeetupDetail meetupId={7} now={AFTER} />);
  expect(await screen.findByRole('link', { name: '복제' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '수정' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '벙 취소' })).not.toBeInTheDocument();
  ended.unmount();

  // given: 취소된 벙
  mockServer({
    '/meetups/7': detail({ status: 'CANCELED', canceledAt: '2099-12-02T00:00:00Z' }),
    '/meetups/7/applications': ok([]),
  });
  renderAdmin(<MeetupDetail meetupId={7} now={BEFORE} />);
  expect(await screen.findByText('취소된 벙')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '복제' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '수정' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '벙 취소' })).not.toBeInTheDocument();
});

it('cancels after confirming', async () => {
  // given
  let canceled = false;
  const server = mockServer({
    '/meetups/7': () =>
      canceled ? detail({ status: 'CANCELED', canceledAt: '2099-12-02T00:00:00Z' }) : detail(),
    '/meetups/7/applications': ok([]),
    'POST /meetups/7/cancel': () => {
      canceled = true;
      return ok(meetup({ status: 'CANCELED' }));
    },
  });
  renderAdmin(<MeetupDetail meetupId={7} now={BEFORE} />);
  await userEvent.click(await screen.findByRole('button', { name: '벙 취소' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText('금요 벙 — 신청한 사람 모두에게 취소 알림이 가고 되돌릴 수 없어요.'),
  ).toBeInTheDocument();
  expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

  // when
  await userEvent.click(within(dialog).getByRole('button', { name: '벙 취소 확정' }));

  // then
  expect(await screen.findByText('취소된 벙')).toBeInTheDocument();
  expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
    '/meetups/7/cancel',
  ]);
  expect(gets(server, '/meetups/7')).toBe(2);
  expect(gets(server, '/meetups/7/applications')).toBe(2);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByRole('button', { name: '벙 취소' })).not.toBeInTheDocument();
});

it('refetches when the meetup already started', async () => {
  // given
  const server = mockServer({
    '/meetups/7': detail(),
    '/meetups/7/applications': ok([]),
    'POST /meetups/7/cancel': fail(409, 'MEETUP_ALREADY_STARTED', '이미 시작한 벙입니다.'),
  });
  renderAdmin(<MeetupDetail meetupId={7} now={BEFORE} />);
  await userEvent.click(await screen.findByRole('button', { name: '벙 취소' }));

  // when
  await userEvent.click(screen.getByRole('button', { name: '벙 취소 확정' }));

  // then
  expect(await screen.findByText('이미 시작한 벙입니다.')).toBeInTheDocument();
  expect(gets(server, '/meetups/7')).toBe(2);
  expect(gets(server, '/meetups/7/applications')).toBe(2);
});

it('shows not found for an invalid id', async () => {
  // given: 숫자가 아닌 주소는 요청하지 않는다
  const server = mockServer({});
  const invalid = renderAdmin(<MeetupDetail meetupId={parseId('abc')} />);

  // then
  expect(screen.getByRole('heading', { name: '벙을 찾을 수 없어요' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '벙 목록으로' })).toHaveAttribute(
    'href',
    '/admin/meetups',
  );
  expect(server.calls).toHaveLength(0);
  invalid.unmount();

  // given: 없는 벙
  mockServer({
    '/meetups/7': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없습니다.'),
    '/meetups/7/applications': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없습니다.'),
  });
  renderAdmin(<MeetupDetail meetupId={7} />);
  expect(await screen.findByRole('heading', { name: '벙을 찾을 수 없어요' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '벙 목록으로' })).toHaveAttribute(
    'href',
    '/admin/meetups',
  );
});

it('drops edit and remove actions once the start time passes, without a refetch', async () => {
  // given: 시작이 곧이다
  const startsAt = new Date(Date.now() + 1500).toISOString();
  const endsAt = new Date(Date.now() + 3_600_000).toISOString();
  mockServer({
    '/meetups/7': detail({ startsAt, endsAt }),
    '/meetups/7/applications': ok([application(1)]),
  });
  renderAdmin(<MeetupDetail meetupId={7} />);
  expect(await screen.findByRole('link', { name: '수정' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: '소모임1 내보내기' })).toBeInTheDocument();

  // when: 시각이 지난다
  // then
  await waitFor(
    () => expect(screen.queryByRole('link', { name: '수정' })).not.toBeInTheDocument(),
    {
      timeout: 3000,
    },
  );
  expect(screen.queryByRole('button', { name: '소모임1 내보내기' })).not.toBeInTheDocument();
  expect(screen.getByText('진행 중')).toBeInTheDocument();
});
