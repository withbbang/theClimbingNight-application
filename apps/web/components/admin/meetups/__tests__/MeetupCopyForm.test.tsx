import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MeetupCopyForm } from '@/components/admin/meetups/MeetupCopyForm';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { MeetupDetailResponse, MeetupResponse } from '@/types/api/meetup';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

beforeEach(() => push.mockClear());

const detail = (over: Partial<MeetupResponse> = {}): Reply =>
  ok({
    meetup: {
      id: 7,
      title: '금요 벙',
      description: null,
      placeName: '클라이밍장',
      startsAt: '2099-12-05T10:30:00Z',
      endsAt: '2099-12-05T16:00:00Z',
      capacity: 12,
      lateCancelHours: 24,
      participantsVisible: true,
      status: 'OPEN',
      canceledAt: null,
      host: null,
      ...over,
    },
    confirmedCount: 0,
    waitlistCount: 0,
    my: null,
    participants: null,
  } satisfies MeetupDetailResponse);

it('defaults to a week later with the same times', async () => {
  // given
  mockServer({ '/meetups/7': detail() });

  // when
  renderAdmin(<MeetupCopyForm meetupId={7} />);

  // then
  expect(await screen.findByLabelText('날짜')).toHaveValue('2099-12-12');
  expect(
    screen.getByText('제목, 장소, 정원, 설명은 그대로 두고 날짜만 새로 골라요.'),
  ).toBeInTheDocument();
  expect(screen.getByText('다음 날 01:00에 끝나요.')).toBeInTheDocument();
});

describe('when a week later has passed', () => {
  afterEach(() => vi.useRealTimers());

  it('uses today if the start time is still ahead, else tomorrow', async () => {
    // given: 서울 2026-12-03 12:00
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T03:00:00Z'));
    const old = (startsAt: string) => detail({ startsAt, endsAt: '2020-01-01T15:00:00Z' });

    // when: 19:30 시작이라 오늘은 아직 안 지났다
    mockServer({ '/meetups/7': old('2020-01-01T10:30:00Z') });
    const first = renderAdmin(<MeetupCopyForm meetupId={7} />);

    // then
    expect(await screen.findByLabelText('날짜')).toHaveValue('2026-12-03');
    first.unmount();

    // when: 09:00 시작이라 오늘은 이미 지났다
    mockServer({ '/meetups/7': old('2020-01-01T00:00:00Z') });
    renderAdmin(<MeetupCopyForm meetupId={7} />);

    // then
    expect(await screen.findByLabelText('날짜')).toHaveValue('2026-12-04');
  });
});

it('copies with the chosen date and the original times, then goes to the new meetup', async () => {
  // given
  const server = mockServer({
    '/meetups/7': detail(),
    'POST /meetups/7/copy': { status: 201, body: { success: true, data: { id: 40 } } },
  });
  renderAdmin(<MeetupCopyForm meetupId={7} />);
  const date = await screen.findByLabelText('날짜');
  await userEvent.clear(date);
  await userEvent.type(date, '2099-12-20');

  // when
  await userEvent.click(screen.getByRole('button', { name: '이 날짜로 열기' }));

  // then
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/meetups/40'));
  const post = server.calls.find((c) => c.method === 'POST');
  expect(post?.body).toEqual({
    startsAt: '2099-12-20T19:30:00+09:00',
    endsAt: '2099-12-21T01:00:00+09:00',
  });
});

it('warns it may already be created when the response never came', async () => {
  // given
  mockServer({ '/meetups/7': detail() });
  renderAdmin(<MeetupCopyForm meetupId={7} />);
  await screen.findByLabelText('날짜');

  // when
  await userEvent.click(screen.getByRole('button', { name: '이 날짜로 열기' }));

  // then
  expect(
    await screen.findByText('이미 올라갔을 수 있어요. 목록을 새로고침해 확인한 뒤 다시 해 주세요.'),
  ).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

it('shows the API message for other failures', async () => {
  // given
  mockServer({
    '/meetups/7': detail(),
    'POST /meetups/7/copy': fail(
      400,
      'MEETUP_START_IN_PAST',
      '이미 지난 시각에는 벙을 열 수 없어요.',
    ),
  });
  renderAdmin(<MeetupCopyForm meetupId={7} />);
  await screen.findByLabelText('날짜');

  // when
  await userEvent.click(screen.getByRole('button', { name: '이 날짜로 열기' }));

  // then
  expect(await screen.findByText('이미 지난 시각에는 벙을 열 수 없어요.')).toBeInTheDocument();
});

it('refuses to copy an imported meetup', async () => {
  // given
  mockServer({ '/meetups/7': detail({ capacity: null }) });

  // when
  renderAdmin(<MeetupCopyForm meetupId={7} />);

  // then
  expect(await screen.findByText('가져온 벙은 복제할 수 없어요.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '이 날짜로 열기' })).toBeNull();
});

it('refuses to copy a meetup without an end time', async () => {
  // given
  mockServer({ '/meetups/7': detail({ endsAt: null }) });

  // when
  renderAdmin(<MeetupCopyForm meetupId={7} />);

  // then
  expect(await screen.findByText('종료 시각이 없는 벙은 복제할 수 없어요.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '이 날짜로 열기' })).toBeNull();
});

it('shows not-found for a missing meetup', async () => {
  // given
  mockServer({ '/meetups/7': fail(404, 'COMMON_NOT_FOUND', '없어요') });

  // when
  renderAdmin(<MeetupCopyForm meetupId={7} />);

  // then
  expect(
    await screen.findByRole('heading', { level: 1, name: '벙을 찾을 수 없어요' }),
  ).toBeInTheDocument();
});

it('does not copy twice when pressed again before navigating', async () => {
  // given
  const server = mockServer({
    '/meetups/7': detail(),
    'POST /meetups/7/copy': { status: 201, body: { success: true, data: { id: 40 } } },
  });
  renderAdmin(<MeetupCopyForm meetupId={7} />);
  const button = await screen.findByRole('button', { name: '이 날짜로 열기' });
  await userEvent.click(button);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

  // when: 이동이 끝나기 전 다시 누른다
  await userEvent.click(button);

  // then
  expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
});
