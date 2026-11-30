import { createElement, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import { useRoomMessages } from '@/hooks/use-room-messages';
import { ApiError } from '@/lib/api-error';
import { dmApi } from '@/lib/dm-api';
import { sessionStore } from '@/lib/session-store';
import { tokens } from '@/test-utils/tokens';
import type { CursorResponse } from '@/types/api/common';
import type { DmMessageResponse, DmRoomResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('@/lib/haptics', () => ({ notifyError: jest.fn(), notifySuccess: jest.fn() }));
jest.mock('@/lib/dm-api', () => ({
  DM_MESSAGES_PAGE_SIZE: 20,
  dmApi: {
    room: jest.fn(),
    messages: jest.fn(),
    messagesAfter: jest.fn(),
    send: jest.fn(),
    read: jest.fn(),
  },
}));
// 훅만 렌더하니 내비게이션이 없다. 마운트된 동안 포커스를 가진 것으로 본다.
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});

const ROOM_ID = 1;

const message = (id: number, over: Partial<DmMessageResponse> = {}): DmMessageResponse => ({
  id,
  roomId: ROOM_ID,
  type: 'TEXT',
  sender: { id: 2, nickname: '벽돌', avatarUrl: null },
  body: `메시지 ${id}`,
  system: null,
  status: 'VISIBLE',
  clientMessageId: null,
  createdAt: '2026-11-24T02:00:00Z',
  ...over,
});

const room: DmRoomResponse = {
  id: ROOM_ID,
  type: 'DIRECT',
  title: null,
  members: [
    { id: 1, nickname: '별이', avatarUrl: null, lastReadMessageId: 3, active: true },
    { id: 2, nickname: '벽돌', avatarUrl: null, lastReadMessageId: 3, active: true },
  ],
  muted: false,
  myLastReadMessageId: 3,
};

const page = (items: DmMessageResponse[], nextCursor: string | null = null) =>
  ({ items, nextCursor }) as CursorResponse<DmMessageResponse>;

let client: QueryClient;
let appStateListeners: ((state: AppStateStatus) => void)[];

beforeEach(async () => {
  jest.resetAllMocks();
  jest.useFakeTimers({ now: new Date('2026-11-24T03:00:00Z') });
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return { remove: () => (appStateListeners = appStateListeners.filter((l) => l !== listener)) };
  });
  jest.mocked(dmApi.room).mockResolvedValue(room);
  jest.mocked(dmApi.messagesAfter).mockResolvedValue(page([]));
  jest.mocked(dmApi.read).mockResolvedValue(undefined);
  await sessionStore.signOut();
  await sessionStore.signIn(tokens('1', 'MEMBER'));
});

afterEach(() => {
  client.clear();
  jest.useRealTimers();
});

async function tick(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function setup() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const hook = await renderHook(() => useRoomMessages(ROOM_ID), { wrapper });
  await tick(10);
  return hook;
}

const ids = (messages: { id: number }[]) => messages.map((m) => m.id);

it('loads the latest page oldest first and prepends older pages', async () => {
  // given
  jest
    .mocked(dmApi.messages)
    .mockResolvedValueOnce(page([message(13), message(12), message(11)], 'c1'))
    .mockResolvedValueOnce(page([message(10), message(9)]));

  // when
  const { result } = await setup();

  // then
  expect(dmApi.messages).toHaveBeenLastCalledWith(ROOM_ID, null);
  expect(ids(result.current.messages)).toEqual([11, 12, 13]);
  expect(result.current.hasOlder).toBe(true);

  // when
  await act(async () => result.current.loadOlder());
  await tick(10);

  // then
  expect(dmApi.messages).toHaveBeenLastCalledWith(ROOM_ID, 'c1');
  expect(ids(result.current.messages)).toEqual([9, 10, 11, 12, 13]);
  expect(result.current.hasOlder).toBe(false);
});

it('pulls messages after the newest id every 3 seconds and merges them', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3), message(2)]));
  jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([message(4)]));
  const { result } = await setup();
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();

  // when
  await tick(3000);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledWith(ROOM_ID, 3);
  expect(ids(result.current.messages)).toEqual([2, 3, 4]);

  // when
  await tick(3000);

  // then
  expect(dmApi.messagesAfter).toHaveBeenLastCalledWith(ROOM_ID, 4);
});

it('keeps pulling right away while nextCursor is present', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest
    .mocked(dmApi.messagesAfter)
    .mockResolvedValueOnce(page([message(4), message(5)], 'more'))
    .mockResolvedValueOnce(page([message(6)]));
  const { result } = await setup();

  // when
  await tick(3000);

  // then
  expect(jest.mocked(dmApi.messagesAfter).mock.calls).toEqual([
    [ROOM_ID, 3],
    [ROOM_ID, 5],
  ]);
  expect(ids(result.current.messages)).toEqual([3, 4, 5, 6]);
});

it('stops pulling in the background and catches up at once when the app returns', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  await setup();
  await act(async () => appStateListeners.forEach((listener) => listener('background')));

  // when
  await tick(9000);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();

  // when
  await act(async () => appStateListeners.forEach((listener) => listener('active')));
  await tick(10);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledTimes(1);
  expect(dmApi.messagesAfter).toHaveBeenCalledWith(ROOM_ID, 3);
});

it('clears its timers when unmounted', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  const { unmount } = await setup();

  // when
  await unmount();
  await tick(9000);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();
});

it('shows a sent message only once when a poll brings it before the response', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  let respond: (saved: DmMessageResponse) => void = () => {};
  jest.mocked(dmApi.send).mockReturnValue(new Promise((resolve) => (respond = resolve)));
  const { result } = await setup();

  // when
  await act(async () => result.current.send('  안녕  '));

  // then
  const [, request] = jest.mocked(dmApi.send).mock.calls[0];
  expect(request.body).toBe('안녕');
  expect(request.clientMessageId).toMatch(/^[0-9a-f-]{36}$/);
  expect(result.current.messages.at(-1)).toMatchObject({ body: '안녕', local: 'sending' });
  expect(result.current.messages.at(-1)?.id).toBeLessThan(0);

  // when
  const saved = message(4, {
    sender: { id: 1, nickname: '별이', avatarUrl: null },
    body: '안녕',
    clientMessageId: request.clientMessageId,
  });
  jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([saved]));
  await tick(3000);

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);

  // when
  await act(async () => respond(saved));
  await tick(10);

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);
  expect(result.current.messages.at(-1)?.local).toBeUndefined();
});

it('marks a failed send and retries with the same clientMessageId', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  const refused = new ApiError('DM_CANNOT_SEND', '메시지를 보낼 수 없는 대화방입니다.', 403);
  jest.mocked(dmApi.send).mockRejectedValueOnce(refused);
  const { result } = await setup();

  // when
  await act(async () => result.current.send('안녕'));
  await tick(10);

  // then
  const [, first] = jest.mocked(dmApi.send).mock.calls[0];
  expect(result.current.messages.at(-1)).toMatchObject({ body: '안녕', local: 'failed' });
  expect(result.current.sendError).toBe(refused);

  // when
  jest.mocked(dmApi.send).mockResolvedValueOnce(
    message(4, {
      sender: { id: 1, nickname: '별이', avatarUrl: null },
      body: '안녕',
      clientMessageId: first.clientMessageId,
    }),
  );
  await act(async () => result.current.retry(first.clientMessageId));
  await tick(10);

  // then
  expect(jest.mocked(dmApi.send).mock.calls[1][1]).toEqual(first);
  expect(ids(result.current.messages)).toEqual([3, 4]);
  expect(result.current.sendError).toBeNull();
});

it('discards a failed message', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest.mocked(dmApi.send).mockRejectedValueOnce(new ApiError('X', '실패', 500));
  const { result } = await setup();
  await act(async () => result.current.send('안녕'));
  await tick(10);
  const [, request] = jest.mocked(dmApi.send).mock.calls[0];

  // when
  await act(async () => result.current.discard(request.clientMessageId));

  // then
  expect(ids(result.current.messages)).toEqual([3]);
  expect(result.current.sendError).toBeNull();
});

it('refuses blank bodies and bodies over 1000 code points', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest.mocked(dmApi.send).mockResolvedValue(message(4));
  const { result } = await setup();

  // when
  await act(async () => result.current.send('   '));
  await act(async () => result.current.send('😀'.repeat(1001)));

  // then
  expect(dmApi.send).not.toHaveBeenCalled();

  // when
  await act(async () => result.current.send('😀'.repeat(1000)));

  // then
  expect(dmApi.send).toHaveBeenCalledTimes(1);
});

it('batches read marks within a second into one request and refreshes the lists', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(6), message(5), message(4)]));
  const { result } = await setup();
  const invalidate = jest.spyOn(client, 'invalidateQueries');

  // when
  await act(async () => {
    result.current.markSeen(4);
    result.current.markSeen(6);
    result.current.markSeen(5);
  });
  await tick(1000);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(1);
  expect(dmApi.read).toHaveBeenCalledWith(ROOM_ID, 6);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: dmKeys.rooms });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: dmKeys.unreadCount });

  // when
  await act(async () => result.current.markSeen(6));
  await tick(1000);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(1);
});

it('does not send read for messages already read', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3), message(2)]));
  const { result } = await setup();

  // when
  await act(async () => result.current.markSeen(3));
  await tick(1000);

  // then
  expect(dmApi.read).not.toHaveBeenCalled();
});
