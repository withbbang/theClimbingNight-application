import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MeetupForm } from '@/components/admin/meetups/MeetupForm';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { todayKst } from '@/lib/kst';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { MeetupDetailResponse, MeetupResponse } from '@/types/api/meetup';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

beforeEach(() => push.mockClear());

const meetup = (over: Partial<MeetupResponse> = {}): MeetupResponse => ({
  id: 7,
  title: '금요 벙',
  description: '설명',
  placeName: '클라이밍장',
  startsAt: '2099-12-05T10:30:00Z',
  endsAt: '2099-12-05T12:30:00Z',
  capacity: 12,
  lateCancelHours: 24,
  participantsVisible: false,
  status: 'OPEN',
  canceledAt: null,
  host: null,
  ...over,
});

const detail = (over: Partial<MeetupResponse> = {}): Reply =>
  ok({
    meetup: meetup(over),
    confirmedCount: 0,
    waitlistCount: 0,
    my: null,
    participants: null,
  } satisfies MeetupDetailResponse);

async function fillNew() {
  await userEvent.type(screen.getByLabelText('제목'), '새 벙');
  await userEvent.type(screen.getByLabelText('장소'), '클라이밍장');
  await userEvent.clear(screen.getByLabelText('날짜'));
  await userEvent.type(screen.getByLabelText('날짜'), '2099-12-05');
  await userEvent.type(screen.getByLabelText('시작 시각'), '1930');
  await userEvent.type(screen.getByLabelText('종료 시각'), '2130');
  await userEvent.type(screen.getByLabelText('정원'), '12');
}

it('starts with today in Seoul, 24 hours and a public roster', () => {
  // when
  renderAdmin(<MeetupForm />);

  // then
  expect(screen.getByLabelText('날짜')).toHaveValue(todayKst());
  expect(screen.getByLabelText('늦은 취소 기준 (시작 몇 시간 전)')).toHaveValue('24');
  expect(screen.getByLabelText('신청자 명단 공개')).toBeChecked();
  expect(screen.getByText('끄면 동호회원에게는 인원만 보여요.')).toBeInTheDocument();
});

it('creates a meetup and goes to it', async () => {
  // given
  const server = mockServer({
    'POST /meetups': { status: 201, body: { success: true, data: meetup({ id: 31 }) } },
  });
  renderAdmin(<MeetupForm />);
  await fillNew();
  await userEvent.type(screen.getByLabelText('설명 (선택)'), ' 메모 ');

  // when
  await userEvent.click(screen.getByRole('button', { name: '벙 열기' }));

  // then
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/meetups/31'));
  const post = server.calls.find((c) => c.method === 'POST');
  expect(post?.path).toBe('/meetups');
  expect(post?.body).toEqual({
    title: '새 벙',
    placeName: '클라이밍장',
    description: '메모',
    startsAt: '2099-12-05T19:30:00+09:00',
    endsAt: '2099-12-05T21:30:00+09:00',
    capacity: 12,
    lateCancelHours: 24,
    participantsVisible: true,
  });
});

it('shows field errors without sending', async () => {
  // given
  const server = mockServer({});
  renderAdmin(<MeetupForm />);

  // when
  await userEvent.click(screen.getByRole('button', { name: '벙 열기' }));

  // then
  expect(screen.getByText('제목을 입력해 주세요.')).toBeInTheDocument();
  expect(screen.getByText('장소를 입력해 주세요.')).toBeInTheDocument();
  expect(screen.getAllByText('시각을 골라 주세요.')).toHaveLength(2);
  expect(screen.getByText('정원은 1명에서 500명까지예요.')).toBeInTheDocument();
  expect(server.calls).toHaveLength(0);
});

it('says when the meetup ends the next day', async () => {
  // given
  renderAdmin(<MeetupForm />);

  // when
  await userEvent.type(screen.getByLabelText('시작 시각'), '1930');
  await userEvent.type(screen.getByLabelText('종료 시각'), '0100');

  // then
  expect(screen.getByText('다음 날 01:00에 끝나요.')).toBeInTheDocument();
});

it('shows the API message for a start in the past', async () => {
  // given
  mockServer({
    'POST /meetups': fail(400, 'MEETUP_START_IN_PAST', '이미 지난 시각에는 벙을 열 수 없어요.'),
  });
  renderAdmin(<MeetupForm />);
  await fillNew();

  // when
  await userEvent.click(screen.getByRole('button', { name: '벙 열기' }));

  // then
  expect(await screen.findByText('이미 지난 시각에는 벙을 열 수 없어요.')).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

it('warns it may already be created when the response never came', async () => {
  // given: 없는 경로는 네트워크 오류
  mockServer({});
  renderAdmin(<MeetupForm />);
  await fillNew();

  // when
  await userEvent.click(screen.getByRole('button', { name: '벙 열기' }));

  // then
  expect(
    await screen.findByText('이미 올라갔을 수 있어요. 목록을 새로고침해 확인한 뒤 다시 해 주세요.'),
  ).toBeInTheDocument();
});

it('fills the edit form from the meetup and saves with PUT', async () => {
  // given
  const server = mockServer({
    '/meetups/7': detail(),
    'PUT /meetups/7': ok(meetup()),
  });
  renderAdmin(<MeetupForm meetupId={7} />);
  expect(await screen.findByLabelText('제목')).toHaveValue('금요 벙');
  expect(screen.getByLabelText('장소')).toHaveValue('클라이밍장');
  expect(screen.getByLabelText('날짜')).toHaveValue('2099-12-05');
  expect(screen.getByLabelText('시작 시각')).toHaveValue('19:30');
  expect(screen.getByLabelText('종료 시각')).toHaveValue('21:30');
  expect(screen.getByLabelText('정원')).toHaveValue('12');
  expect(screen.getByLabelText('신청자 명단 공개')).not.toBeChecked();
  expect(screen.getByLabelText('설명 (선택)')).toHaveValue('설명');

  // when
  await userEvent.clear(screen.getByLabelText('제목'));
  await userEvent.type(screen.getByLabelText('제목'), '토요 벙');
  await userEvent.click(screen.getByRole('button', { name: '저장' }));

  // then
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/meetups/7'));
  const put = server.calls.find((c) => c.method === 'PUT');
  expect(put?.body).toMatchObject({
    title: '토요 벙',
    startsAt: '2099-12-05T19:30:00+09:00',
    endsAt: '2099-12-05T21:30:00+09:00',
    participantsVisible: false,
  });
});

it('goes to the detail only after it has the saved values', async () => {
  // given
  let saved = false;
  const server = mockServer({
    '/meetups/7': () => detail(saved ? { title: '토요 벙' } : {}),
    'PUT /meetups/7': () => {
      saved = true;
      return ok(meetup({ title: '토요 벙' }));
    },
  });
  let detailGetsAtPush = 0;
  push.mockImplementation(() => {
    detailGetsAtPush = server.calls.filter(
      (c) => c.method === 'GET' && c.path === '/meetups/7',
    ).length;
  });
  renderAdmin(<MeetupForm meetupId={7} />);
  await screen.findByLabelText('제목');

  // when
  await userEvent.click(screen.getByRole('button', { name: '저장' }));

  // then: 처음 받은 한 번에 더해 저장 뒤 다시 받은 한 번이 끝난 뒤다
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/meetups/7'));
  expect(detailGetsAtPush).toBe(2);
  push.mockReset();
});

it('does not offer the form once the meetup has started', async () => {
  // given
  mockServer({
    '/meetups/7': detail({ startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-01-01T02:00:00Z' }),
  });

  // when
  renderAdmin(<MeetupForm meetupId={7} />);

  // then
  expect(await screen.findByText('시작했거나 끝난 벙은 고칠 수 없어요.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
  expect(screen.getByRole('link', { name: '벙으로' })).toHaveAttribute('href', '/admin/meetups/7');
});

it('shows the API message and refetches when the meetup started meanwhile', async () => {
  // given
  let gets = 0;
  mockServer({
    '/meetups/7': () =>
      gets++ === 0
        ? detail()
        : detail({ startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-01-01T02:00:00Z' }),
    'PUT /meetups/7': fail(409, 'MEETUP_ALREADY_STARTED', '이미 시작한 벙은 고칠 수 없어요.'),
  });
  renderAdmin(<MeetupForm meetupId={7} />);
  await screen.findByLabelText('제목');

  // when
  await userEvent.click(screen.getByRole('button', { name: '저장' }));

  // then
  expect(await screen.findByText('이미 시작한 벙은 고칠 수 없어요.')).toBeInTheDocument();
  expect(await screen.findByText('시작했거나 끝난 벙은 고칠 수 없어요.')).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

it('shows not-found for a bad id or a missing meetup', async () => {
  // given
  renderAdmin(<MeetupForm meetupId={null} />);

  // then
  expect(
    screen.getByRole('heading', { level: 1, name: '벙을 찾을 수 없어요' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '벙 목록으로' })).toHaveAttribute(
    'href',
    '/admin/meetups',
  );
});

it('does not create twice when pressed again before navigating', async () => {
  // given
  const server = mockServer({
    'POST /meetups': { status: 201, body: { success: true, data: meetup({ id: 31 }) } },
  });
  renderAdmin(<MeetupForm />);
  await fillNew();
  const button = screen.getByRole('button', { name: '벙 열기' });
  await userEvent.click(button);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

  // when
  await userEvent.click(button);

  // then
  expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
});

it('does not save twice when pressed again before navigating', async () => {
  // given
  const server = mockServer({ '/meetups/7': detail(), 'PUT /meetups/7': ok(meetup()) });
  renderAdmin(<MeetupForm meetupId={7} />);
  const button = await screen.findByRole('button', { name: '저장' });
  await userEvent.click(button);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

  // when
  await userEvent.click(button);

  // then
  expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
});

it('says a canceled meetup cannot be edited', async () => {
  // given
  mockServer({ '/meetups/7': detail({ status: 'CANCELED' }) });

  // when
  renderAdmin(<MeetupForm meetupId={7} />);

  // then
  expect(await screen.findByText('취소된 벙은 고칠 수 없어요.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
});
