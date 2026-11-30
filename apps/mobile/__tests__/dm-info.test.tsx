import { act, fireEvent, screen } from 'expo-router/testing-library';

import { clearSessionCache } from '@/lib/query-client';
import { fail, flush, mockServer, ok, renderApp, stackNames } from '@/test-utils/app';
import { press, type } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';
import type { DmRoomResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

const mockDismissTo = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    useRouter: () => {
      const router = actual.useRouter();
      return {
        ...router,
        push: (href: string) => (mockPush(href), router.push(href)),
        dismissTo: (href: string) => (mockDismissTo(href), router.dismissTo(href)),
      };
    },
  };
});

const ROOM = '/dm/rooms/1';
const me = { id: 1, nickname: '별이', avatarUrl: null };
const king = { id: 2, nickname: '클라이밍왕', avatarUrl: null };
const brick = { id: 3, nickname: '벽돌', avatarUrl: null };

const group: DmRoomResponse = {
  id: 1,
  type: 'GROUP',
  title: '주말 볼더링',
  members: [
    { ...me, lastReadMessageId: 5, active: true },
    { ...king, lastReadMessageId: 3, active: true },
    { ...brick, lastReadMessageId: 4, active: true },
    { id: 4, nickname: '나간사람', avatarUrl: null, lastReadMessageId: 1, active: false },
    { id: 5, nickname: null, avatarUrl: null, lastReadMessageId: 1, active: true },
  ],
  muted: false,
  myLastReadMessageId: 5,
};
const direct: DmRoomResponse = {
  id: 1,
  type: 'DIRECT',
  title: null,
  members: [
    { ...me, lastReadMessageId: 2, active: true },
    { ...king, lastReadMessageId: 2, active: false },
  ],
  muted: false,
  myLastReadMessageId: 2,
};
const empty = ok({ items: [], nextCursor: null });
const SEARCH = '/users?nickname=%EC%B0%BE%EB%8A%94&size=20';

async function toggleMute() {
  await fireEvent.press(screen.getByRole('switch', { name: /알림 끄기/ }));
  await flush();
}

beforeEach(async () => {
  mockDismissTo.mockClear();
  mockPush.mockClear();
  await clearSessionCache();
});

it('shows active members and the room name for a group', async () => {
  await startAs('USER');
  mockServer({ [ROOM]: ok(group) });
  await renderApp('/dm/1/info');

  expect(await screen.findByText('주말 볼더링')).toBeOnTheScreen();
  expect(screen.getByText('클라이밍왕')).toBeOnTheScreen();
  expect(screen.getByText('벽돌')).toBeOnTheScreen();
  expect(screen.getByText('탈퇴한 사용자')).toBeOnTheScreen();
  expect(screen.queryByText('나간사람')).toBeNull();
});

it('opens a member profile but not a withdrawn one', async () => {
  await startAs('USER');
  mockServer({ [ROOM]: ok(group), '/users/2': ok({}) });
  await renderApp('/dm/1/info');
  await screen.findByText('클라이밍왕');

  await press('클라이밍왕');
  expect(mockPush).toHaveBeenCalledWith('/users/2');
  expect(screen.queryByRole('button', { name: '탈퇴한 사용자' })).toBeNull();
});

it('shows the other person who left a direct room', async () => {
  await startAs('USER');
  mockServer({ [ROOM]: ok(direct) });
  await renderApp('/dm/1/info');

  expect(await screen.findByText('대화방을 나갔어요')).toBeOnTheScreen();
  expect(screen.queryByText('방 이름 바꾸기')).toBeNull();
  expect(screen.queryByText('초대하기')).toBeNull();
});

it('renames a group', async () => {
  await startAs('USER');
  const server = mockServer({ [ROOM]: ok(group), 'PATCH /dm/rooms/1': ok(group) });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await press('방 이름 바꾸기');
  await type('방 이름', ' 금요 번개 ');
  await press('저장');

  expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: '금요 번개' });
});

it('clears the name with a blank value', async () => {
  await startAs('USER');
  const server = mockServer({ [ROOM]: ok(group), 'PATCH /dm/rooms/1': ok(group) });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await press('방 이름 바꾸기');
  await type('방 이름', '   ');
  await press('저장');

  expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: null });
});

it('invites people and shows the server error when full', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [SEARCH]: ok([{ id: 9, nickname: '찾는사람', avatarUrl: null }]),
    'POST /dm/rooms/1/members': fail(409, 'DM_ROOM_FULL', '대화방이 가득 찼어요.'),
  });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await press('초대하기');
  await type('닉네임으로 찾기', '찾는');
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });
  await flush();
  await press('찾는사람');
  await press('초대 보내기');

  expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({ userIds: [9] });
  expect(screen.getByText('대화방이 가득 찼어요.')).toBeOnTheScreen();
});

it('mutes optimistically', async () => {
  await startAs('USER');
  const server = mockServer({ [ROOM]: ok(group), 'PUT /dm/rooms/1/settings': ok(null) });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await toggleMute();

  expect(server.calls.find((c) => c.method === 'PUT')?.body).toEqual({ muted: true });
  expect(screen.getByRole('switch', { name: /알림 끄기/ })).toBeChecked();
});

it('ignores a second tap while muting and keeps the switch on', async () => {
  await startAs('USER');
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = mockServer({
    [ROOM]: ok(group),
    'PUT /dm/rooms/1/settings': async () => {
      await gate;
      return ok(null);
    },
  });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');
  const toggle = () => screen.getByRole('switch', { name: /알림 끄기/ });

  await fireEvent.press(toggle());
  await flush();
  expect(toggle()).toBeChecked();
  await fireEvent.press(toggle());
  await flush();

  expect(server.count('PUT /dm/rooms/1/settings')).toBe(1);
  expect(toggle()).toBeChecked();

  await act(async () => release());
  await flush();
  expect(toggle()).toBeChecked();
});

it('reverts the switch when muting fails', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    'PUT /dm/rooms/1/settings': fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.'),
  });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await toggleMute();

  expect(screen.getByRole('switch', { name: /알림 끄기/ })).not.toBeChecked();
  expect(screen.getByText('잠시 후 다시 시도해 주세요.')).toBeOnTheScreen();
});

it('leaves a group and goes back to the list', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    'DELETE /dm/rooms/1/members/me': ok(null),
    '/dm/rooms?size=20': empty,
  });
  await renderApp('/dm/1/info');
  await screen.findByText('주말 볼더링');

  await press('나가기');
  expect(screen.getByText('다른 멤버에게 나갔다고 보여요')).toBeOnTheScreen();
  await press('나가기');

  expect(
    server.calls.some((c) => c.method === 'DELETE' && c.path === '/dm/rooms/1/members/me'),
  ).toBe(true);
  expect(screen).toHavePathname('/dm');
});

it('uses the direct leave message', async () => {
  await startAs('USER');
  mockServer({ [ROOM]: ok(direct) });
  await renderApp('/dm/1/info');
  await screen.findByText('대화방을 나갔어요');

  await press('나가기');

  expect(screen.getByText('내 목록에서 대화가 사라져요')).toBeOnTheScreen();
});

describe('after leaving', () => {
  const MESSAGES = '/dm/rooms/1/messages?size=20';
  const text = (id: number, body: string) => ({
    id,
    roomId: 1,
    type: 'TEXT' as const,
    sender: king,
    body,
    system: null,
    status: 'VISIBLE' as const,
    clientMessageId: null,
    createdAt: '2026-11-24T02:00:00Z',
  });
  const kingProfile = {
    id: 2,
    nickname: '클라이밍왕',
    bio: null,
    profileImage: null,
    postCount: 0,
    mine: false,
  };

  /** 나가기 전·나간 뒤·다시 연 뒤로 서버 응답이 바뀐다. 나간 방의 메시지는 볼 수 없다. */
  function serverFor(room: DmRoomResponse) {
    let phase: 'before' | 'left' | 'reopened' = 'before';
    const server = mockServer({
      [ROOM]: () =>
        phase === 'left' ? fail(404, 'COMMON_NOT_FOUND', '찾을 수 없어요.') : ok(room),
      [MESSAGES]: () => {
        if (phase === 'left') {
          return fail(404, 'COMMON_NOT_FOUND', '찾을 수 없어요.');
        }
        return ok({
          items: [phase === 'before' ? text(3, '예전 대화') : text(10, '다시 만난 대화')],
          nextCursor: null,
        });
      },
      '/dm/rooms/1/messages?after=3': empty,
      '/dm/rooms/1/messages?after=10': empty,
      'DELETE /dm/rooms/1/members/me': () => {
        phase = 'left';
        return ok(null);
      },
      'POST /dm/rooms/direct': () => {
        if (phase === 'left') {
          phase = 'reopened';
        }
        return ok(room);
      },
      '/dm/rooms?size=20': empty,
      '/dm/unread-count': ok({ count: 0 }),
      '/blocks': ok([]),
      '/users/2/profile': ok(kingProfile),
      '/users/2/posts?size=18': empty,
    });
    return server;
  }

  async function openFromProfile() {
    await act(async () => fireEvent.press(screen.getByRole('button', { name: '메시지' })));
    // 방 정보 다음에 메시지를 받는다.
    await flush();
    await flush();
  }

  async function leaveFromInfo() {
    await act(async () => fireEvent.press(screen.getByRole('button', { name: '대화방 정보' })));
    await flush();
    await press('나가기');
    await press('나가기');
    await flush();
  }

  it('takes the room and its info off the stack, so back from the list does not return to it', async () => {
    await startAs('USER');
    serverFor(direct);
    const app = await renderApp('/users/2');
    await openFromProfile();
    expect(screen).toHavePathname('/dm/1');

    await leaveFromInfo();

    expect(screen).toHavePathname('/dm');
    expect(stackNames(app)).toEqual(['(tabs)', 'users/[id]:2', 'dm/index']);
    await act(async () => require('expo-router').router.back());
    await flush();
    expect(screen).toHavePathname('/users/2');
  });

  it('does not show the earlier conversation when the same 1:1 is opened again', async () => {
    await startAs('USER');
    serverFor(direct);
    await renderApp('/users/2');
    await openFromProfile();
    expect(screen.getByText('예전 대화')).toBeOnTheScreen();

    await leaveFromInfo();
    await act(async () => require('expo-router').router.push('/users/2'));
    await flush();
    await openFromProfile();

    expect(screen).toHavePathname('/dm/1');
    expect(screen.getByText('다시 만난 대화')).toBeOnTheScreen();
    expect(screen.queryByText('예전 대화')).toBeNull();
  });
});
