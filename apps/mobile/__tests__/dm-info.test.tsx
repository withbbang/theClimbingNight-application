import { act, fireEvent, screen } from 'expo-router/testing-library';

import { clearSessionCache } from '@/lib/query-client';
import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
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

  expect(server.calls.some((c) => c.method === 'DELETE' && c.path === '/dm/rooms/1/members/me')).toBe(
    true,
  );
  expect(mockDismissTo).toHaveBeenCalledWith('/dm');
});

it('uses the direct leave message', async () => {
  await startAs('USER');
  mockServer({ [ROOM]: ok(direct) });
  await renderApp('/dm/1/info');
  await screen.findByText('대화방을 나갔어요');

  await press('나가기');

  expect(screen.getByText('내 목록에서 대화가 사라져요')).toBeOnTheScreen();
});
