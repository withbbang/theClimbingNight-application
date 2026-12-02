import { act, screen } from 'expo-router/testing-library';

import { clearSessionCache } from '@/lib/query-client';
import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { press, type } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';
import type { DmRoomResponse, UserSearchResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

const mockReplace = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    useRouter: () => {
      const router = actual.useRouter();
      return { ...router, replace: (href: string) => (mockReplace(href), router.replace(href)) };
    },
  };
});

const SEARCH = '/users?nickname=%ED%81%B4%EB%9D%BC&size=20';
const user = (id: number, nickname: string): UserSearchResponse => ({
  id,
  nickname,
  avatarUrl: null,
});
const room = (over: Partial<DmRoomResponse> = {}): DmRoomResponse => ({
  id: 9,
  type: 'DIRECT',
  title: null,
  members: [],
  muted: false,
  myLastReadMessageId: 0,
  ...over,
});
const roomRoutes = {
  '/dm/rooms/9': ok(room()),
  '/dm/rooms/9/messages?size=20': ok({ items: [], nextCursor: null }),
  '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
};

beforeEach(async () => {
  mockReplace.mockClear();
  await clearSessionCache();
});

async function search(text: string) {
  await type('닉네임으로 찾기', text);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });
  await flush();
}

it('does not search under 2 characters', async () => {
  await startAs('USER');
  const server = mockServer({});
  await renderApp('/dm/new');

  await search('클');

  expect(server.calls.filter((c) => c.path.startsWith('/users?'))).toHaveLength(0);
});

it('debounces the search and shows the empty result', async () => {
  await startAs('USER');
  const server = mockServer({ [SEARCH]: ok([]) });
  await renderApp('/dm/new');

  await type('닉네임으로 찾기', '클');
  await type('닉네임으로 찾기', '클라');
  expect(server.count(SEARCH)).toBe(0);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });
  await flush();

  expect(server.count(SEARCH)).toBe(1);
  expect(screen.getByText('찾는 사람이 없어요')).toBeOnTheScreen();
});

it('opens a direct room with one picked user', async () => {
  await startAs('USER');
  const server = mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕')]),
    'POST /dm/rooms/direct': ok(room()),
    ...roomRoutes,
  });
  await renderApp('/dm/new');
  await search('클라');

  await press('클라이밍왕');
  expect(screen.queryByLabelText('방 이름 (선택)')).toBeNull();
  await press('대화 시작');

  expect(server.calls.find((c) => c.path === '/dm/rooms/direct')?.body).toEqual({ userId: 2 });
  expect(mockReplace).toHaveBeenCalledWith('/dm/9');
});

it('removes a picked user by pressing the chip', async () => {
  await startAs('USER');
  mockServer({ [SEARCH]: ok([user(2, '클라이밍왕')]) });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');

  await press('클라이밍왕 빼기');

  expect(screen.queryByRole('button', { name: '클라이밍왕 빼기' })).toBeNull();
});

it('creates a group with a title for two or more users', async () => {
  await startAs('USER');
  const server = mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕'), user(3, '클라곰')]),
    'POST /dm/rooms': ok(room({ type: 'GROUP' })),
    ...roomRoutes,
  });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');
  await press('클라곰');

  await type('방 이름 (선택)', '금요 번개');
  await press('단체방 만들기');

  expect(server.calls.find((c) => c.method === 'POST' && c.path === '/dm/rooms')?.body).toEqual({
    title: '금요 번개',
    memberIds: [2, 3],
  });
  expect(mockReplace).toHaveBeenCalledWith('/dm/9');
});

it('sends a null title when the name is blank', async () => {
  await startAs('USER');
  const server = mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕'), user(3, '클라곰')]),
    'POST /dm/rooms': ok(room({ type: 'GROUP' })),
    ...roomRoutes,
  });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');
  await press('클라곰');
  await press('단체방 만들기');

  expect(server.calls.find((c) => c.method === 'POST' && c.path === '/dm/rooms')?.body).toEqual({
    title: null,
    memberIds: [2, 3],
  });
});

it('shows the server error and stays', async () => {
  await startAs('USER');
  mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕')]),
    'POST /dm/rooms/direct': fail(403, 'DM_CANNOT_SEND', '이 사용자에게는 메시지를 보낼 수 없어요.'),
  });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');
  await press('대화 시작');

  expect(screen.getByText('이 사용자에게는 메시지를 보낼 수 없어요.')).toBeOnTheScreen();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('does not treat /dm/new as a room id', async () => {
  await startAs('USER');
  mockServer({});
  await renderApp('/dm/new');

  expect(screen.getByLabelText('닉네임으로 찾기')).toBeOnTheScreen();
});

it('clears the error banner when the selection changes', async () => {
  await startAs('USER');
  mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕')]),
    'POST /dm/rooms/direct': fail(403, 'DM_CANNOT_SEND', '이 사용자에게는 메시지를 보낼 수 없어요.'),
  });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');
  await press('대화 시작');
  expect(screen.getByText('이 사용자에게는 메시지를 보낼 수 없어요.')).toBeOnTheScreen();

  await press('클라이밍왕 빼기');

  expect(screen.queryByText('이 사용자에게는 메시지를 보낼 수 없어요.')).toBeNull();
});

it('keeps the error of a request that was in flight while the selection changed', async () => {
  await startAs('USER');
  let reply: (value: ReturnType<typeof fail>) => void = () => {};
  mockServer({
    [SEARCH]: ok([user(2, '클라이밍왕')]),
    'POST /dm/rooms/direct': () => new Promise((resolve) => (reply = resolve)),
  });
  await renderApp('/dm/new');
  await search('클라');
  await press('클라이밍왕');
  await press('대화 시작');

  // when: 응답 전에 선택을 바꾸고, 그 뒤 요청이 실패하면
  await press('클라이밍왕 빼기');
  await act(async () => reply(fail(403, 'DM_CANNOT_SEND', '이 사용자에게는 메시지를 보낼 수 없어요.')));
  await flush();

  // then: 오류가 화면에 온다
  expect(screen.getByText('이 사용자에게는 메시지를 보낼 수 없어요.')).toBeOnTheScreen();
});
