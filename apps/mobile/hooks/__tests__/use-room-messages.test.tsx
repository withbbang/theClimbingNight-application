import { createElement, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import { useDmRealtime } from '@/hooks/use-dm-realtime';
import { DM_FALLBACK_PULL_MS, useRoomMessages } from '@/hooks/use-room-messages';
import { ApiError } from '@/lib/api-error';
import { dmApi } from '@/lib/dm-api';
import { dmSocket } from '@/lib/dm-socket';
import { sessionStore } from '@/lib/session-store';
import { FakeWebSocket } from '@/test-utils/fake-websocket';
import { tokens } from '@/test-utils/tokens';
import type { CursorResponse } from '@/types/api/common';
import type { LocalMessage } from '@/lib/dm-messages';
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
    image: jest.fn(),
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
  image: null,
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

async function setup(reuseClient = false) {
  if (!reuseClient) {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  }
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  // 루트 레이아웃처럼 연결과 이벤트 반영을 같이 둔다.
  const hook = await renderHook(
    () => {
      useDmRealtime();
      return useRoomMessages(ROOM_ID);
    },
    { wrapper },
  );
  await tick(10);
  return hook;
}

/** 훅을 그리기 전에 연결을 열어 둔다. 첫 페이지를 열린 연결에서 받는다. */
async function openBeforeRender() {
  await act(async () => dmSocket.start());
  await tick(10);
  await act(async () => FakeWebSocket.last().open());
}

async function openSocket() {
  await act(async () => FakeWebSocket.last().open());
  await tick(10);
}

/** 서버가 연결을 끊는다. 연결 관리자는 1초 뒤 새 연결을 만든다. */
async function dropSocket() {
  await act(async () => FakeWebSocket.last().close(1006));
  await tick(1000);
}

async function emit(type: 'dm.message.created' | 'dm.message.updated', msg: DmMessageResponse) {
  await act(async () =>
    FakeWebSocket.last().message({ type, data: { roomId: ROOM_ID, message: msg } }),
  );
  await tick(10);
}

const mine = (id: number, clientMessageId: string, body = '안녕') =>
  message(id, { sender: { id: 1, nickname: '별이', avatarUrl: null }, body, clientMessageId });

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

it('does not pull after while the connection is open', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3), message(2)]));
  await openBeforeRender();

  // when
  await setup();
  await tick(3000);
  await tick(DM_FALLBACK_PULL_MS);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();
});

it('shows a message from a created event', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  await openBeforeRender();
  const { result } = await setup();

  // when
  await emit('dm.message.created', message(4));

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();
});

it('fills the gap after syncedId when the connection opens again', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest
    .mocked(dmApi.send)
    .mockImplementation(async (_room, request) => mine(9, request.clientMessageId));
  await openBeforeRender();
  const { result } = await setup();
  // 이벤트는 syncedId를 올리지 않는다. 앞 메시지의 이벤트가 늦거나 빠질 수 있다.
  await emit('dm.message.created', message(4));
  await dropSocket();
  // 끊긴 사이 보낸 응답으로 더 큰 id가 캐시에 들어온다. 5~8은 아직 못 받았다.
  await act(async () => result.current.send('안녕'));
  await tick(10);
  expect(ids(result.current.messages)).toEqual([3, 4, 9]);
  jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([message(5), message(9)]));

  // when
  await openSocket();

  // then
  expect(jest.mocked(dmApi.messagesAfter).mock.calls).toEqual([[ROOM_ID, 3]]);
  expect(ids(result.current.messages)).toEqual([3, 4, 5, 9]);
  // REST로 받은 데까지만 syncedId로 삼는다.
  expect(client.getQueryData(dmKeys.messages(ROOM_ID))).toMatchObject({
    syncedId: 9,
    syncedEpoch: dmSocket.epoch(),
  });
});

it('refetches a message whose event was skipped after a later event arrived', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(9)]));
  await openBeforeRender();
  const { result } = await setup();
  // 10의 이벤트는 오지 않고(서버 큐 넘침·순서 뒤바뀜) 11만 왔다.
  await emit('dm.message.created', message(11));
  await dropSocket();
  jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([message(10), message(11)]));

  // when
  await openSocket();

  // then
  expect(jest.mocked(dmApi.messagesAfter).mock.calls).toEqual([[ROOM_ID, 9]]);
  expect(ids(result.current.messages)).toEqual([9, 10, 11]);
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
  await openSocket();

  // then
  expect(jest.mocked(dmApi.messagesAfter).mock.calls).toEqual([
    [ROOM_ID, 3],
    [ROOM_ID, 5],
  ]);
  expect(ids(result.current.messages)).toEqual([3, 4, 5, 6]);
});

it('pulls after syncedId every 10 seconds while the connection is not open', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3), message(2)]));
  jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([message(4)]));
  const { result } = await setup();

  // when
  await tick(DM_FALLBACK_PULL_MS - 100);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();

  // when
  await tick(100);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledWith(ROOM_ID, 3);
  expect(ids(result.current.messages)).toEqual([2, 3, 4]);

  // when
  await tick(DM_FALLBACK_PULL_MS);

  // then
  expect(dmApi.messagesAfter).toHaveBeenLastCalledWith(ROOM_ID, 4);
  expect(dmApi.messagesAfter).toHaveBeenCalledTimes(2);
});

it('stops pulling in the background and catches up at once when the app returns', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  await setup();
  await act(async () => appStateListeners.forEach((listener) => listener('background')));

  // when
  await tick(DM_FALLBACK_PULL_MS * 2);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();

  // when
  // 돌아오면 다시 연결을 기다렸다가 열리면 한 번 받는다.
  await act(async () => appStateListeners.forEach((listener) => listener('active')));
  await tick(10);
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();
  await act(async () => FakeWebSocket.last().open());
  await tick(10);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledTimes(1);
  expect(dmApi.messagesAfter).toHaveBeenCalledWith(ROOM_ID, 3);
});

it('catches up at once when reconnecting fails after the app returns', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  await setup();
  await act(async () => appStateListeners.forEach((listener) => listener('background')));
  await act(async () => appStateListeners.forEach((listener) => listener('active')));
  await tick(10);
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();

  // when
  await act(async () => FakeWebSocket.last().close(1006));
  await tick(10);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledTimes(1);
  expect(jest.mocked(dmApi.messages).mock.calls).toEqual([
    [ROOM_ID, null],
    [ROOM_ID, null],
  ]);
});

it('catches up at once when entering a room already in the cache', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValueOnce(page([message(3)]));
  const first = await setup();
  await first.unmount();
  // 나가 있던 사이 운영진이 가렸다. 이벤트를 받을 화면이 없었어도 들어오면 최신 페이지로 고친다.
  jest
    .mocked(dmApi.messages)
    .mockResolvedValueOnce(page([message(3, { status: 'HIDDEN', body: null })]));

  // when
  const hook = await renderHook(() => useRoomMessages(ROOM_ID), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  await tick(10);

  // then
  expect(dmApi.messagesAfter).toHaveBeenCalledWith(ROOM_ID, 3);
  expect(jest.mocked(dmApi.messages).mock.calls).toEqual([
    [ROOM_ID, null],
    [ROOM_ID, null],
  ]);
  expect(hook.result.current.messages).toEqual([
    expect.objectContaining({ id: 3, status: 'HIDDEN', body: null }),
  ]);
  await hook.unmount();
});

it('fixes a message deleted while disconnected when the connection opens again', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValueOnce(page([message(4), message(3)]));
  await openBeforeRender();
  const { result } = await setup();
  await dropSocket();
  // 끊긴 사이 상대가 4를 모두에게 지웠다. 그 updated 이벤트는 오지 않는다.
  jest
    .mocked(dmApi.messages)
    .mockResolvedValueOnce(page([message(4, { status: 'DELETED', body: null }), message(3)]));

  // when
  await openSocket();

  // then
  expect(dmApi.messages).toHaveBeenLastCalledWith(ROOM_ID, null);
  expect(result.current.messages.find((m) => m.id === 4)).toMatchObject({
    status: 'DELETED',
    body: null,
  });
  // 상태만 고치고 빈 곳 채우기 기준은 그대로 after가 정한다.
  expect(client.getQueryData(dmKeys.messages(ROOM_ID))).toMatchObject({
    syncedId: 4,
    syncedEpoch: dmSocket.epoch(),
  });
});

it('does not insert messages from the latest page that are not in the cache', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValueOnce(page([message(3)]));
  await openBeforeRender();
  const { result } = await setup();
  await dropSocket();
  // after 응답과 최신 페이지 사이에 온 메시지는 이벤트가 이어서 준다. 여기서 끼워 넣지 않는다.
  jest.mocked(dmApi.messages).mockResolvedValueOnce(page([message(9), message(3)]));

  // when
  await openSocket();

  // then
  expect(ids(result.current.messages)).toEqual([3]);
});

it('clears its timers when unmounted', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  const { unmount } = await setup();

  // when
  await unmount();
  await tick(DM_FALLBACK_PULL_MS * 2);

  // then
  expect(dmApi.messagesAfter).not.toHaveBeenCalled();
});

it('shows a sent message only once when its created event comes before the response', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  let respond: (saved: DmMessageResponse) => void = () => {};
  jest.mocked(dmApi.send).mockReturnValue(new Promise((resolve) => (respond = resolve)));
  await openBeforeRender();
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
  const saved = mine(4, request.clientMessageId);
  await emit('dm.message.created', saved);

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);

  // when
  await act(async () => respond(saved));
  await tick(10);

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);
  expect(result.current.messages.at(-1)?.local).toBeUndefined();
});

it('shows a message as sent when its created event comes after the response was lost', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest.mocked(dmApi.send).mockRejectedValueOnce(new ApiError('CLIENT_NETWORK', '끊김', 0));
  await openBeforeRender();
  const { result } = await setup();
  await act(async () => result.current.send('안녕'));
  await tick(10);
  expect(result.current.messages.at(-1)).toMatchObject({ local: 'failed' });
  const [, request] = jest.mocked(dmApi.send).mock.calls[0];

  // when
  await emit('dm.message.created', mine(4, request.clientMessageId));

  // then
  expect(ids(result.current.messages)).toEqual([3, 4]);
  expect(result.current.messages.at(-1)?.local).toBeUndefined();
});

it('keeps the sending bubble when the dm queries are invalidated', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest.mocked(dmApi.send).mockReturnValue(new Promise(() => {}));
  const { result } = await setup();
  await act(async () => result.current.send('안녕'));

  // when
  await act(async () => client.invalidateQueries({ queryKey: dmKeys.all }));
  await tick(10);

  // then
  expect(dmApi.messages).toHaveBeenCalledTimes(1);
  expect(result.current.messages.at(-1)).toMatchObject({ body: '안녕', local: 'sending' });
});

it('does not resend a read the server refused with 400', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(6), message(5), message(4)]));
  jest.mocked(dmApi.read).mockRejectedValueOnce(new ApiError('INVALID_INPUT', '잘못됨', 400));
  const { result } = await setup();

  // when
  await act(async () => result.current.markSeen(5));
  await tick(1000);
  await tick(30_000);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(1);

  // when
  await act(async () => result.current.markSeen(6));
  await tick(1000);

  // then
  expect(jest.mocked(dmApi.read).mock.calls).toEqual([
    [ROOM_ID, 5],
    [ROOM_ID, 6],
  ]);
});

it('retries a read that failed with 500 after 2, 4 and 8 seconds and then stops', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(5), message(4)]));
  jest.mocked(dmApi.read).mockRejectedValue(new ApiError('INTERNAL_ERROR', '오류', 500));
  const { result } = await setup();
  await act(async () => result.current.markSeen(5));
  await tick(1000);
  expect(dmApi.read).toHaveBeenCalledTimes(1);

  // when
  await tick(1999);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(1);

  // when
  await tick(1);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(2);

  // when
  await tick(4000);
  await tick(8000);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(4);

  // when
  await tick(60_000);

  // then
  expect(dmApi.read).toHaveBeenCalledTimes(4);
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

it('clears the send error once the failed text arrives from the server even if a failed photo remains', async () => {
  // given
  jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
  jest.mocked(dmApi.send).mockRejectedValueOnce(new ApiError('CLIENT_NETWORK', '끊김', 0));
  await openBeforeRender();
  const { result } = await setup();
  const failedPhoto: LocalMessage = {
    ...message(-50, { type: 'IMAGE', body: null, clientMessageId: 'photo-1' }),
    sender: { id: 1, nickname: '별이', avatarUrl: null },
    local: 'failed',
    localImage: {
      uri: 'file:///a.jpg',
      width: 10,
      height: 10,
      progress: 0,
      assetUri: 'file:///a.heic',
      errorText: '사진을 보내지 못했어요',
    },
  };
  await act(async () => {
    client.setQueryData(dmKeys.messages(ROOM_ID), (prev: { messages: LocalMessage[] }) => ({
      ...prev,
      messages: [...prev.messages, failedPhoto],
    }));
  });
  await act(async () => result.current.send('안녕'));
  await tick(10);
  const [, request] = jest.mocked(dmApi.send).mock.calls[0];
  expect(result.current.sendError).not.toBeNull();

  // when
  await emit('dm.message.created', mine(4, request.clientMessageId));

  // then
  expect(result.current.messages.some((m) => m.local === 'failed' && m.localImage)).toBe(true);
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

describe('pending photos', () => {
  const pendingPhoto = (id: number, mediaId: number, clientMessageId: string): LocalMessage => ({
    ...mine(0, clientMessageId),
    id,
    type: 'IMAGE',
    body: null,
    local: 'processing',
    localImage: {
      uri: 'file:///a.jpg',
      width: 10,
      height: 10,
      progress: 1,
      mediaId,
      assetUri: 'file:///a.heic',
    },
  });
  const status = (mediaId: number, state: 'FAILED' | 'READY') =>
    ({ mediaId, status: state, messageId: null, image: null }) as Awaited<
      ReturnType<typeof dmApi.image>
    >;
  const addLocal = (local: LocalMessage) =>
    act(async () => {
      client.setQueryData(dmKeys.messages(ROOM_ID), (prev: { messages: LocalMessage[] }) => ({
        ...prev,
        messages: [...prev.messages, local],
      }));
    });
  const locals = () =>
    (client.getQueryData(dmKeys.messages(ROOM_ID)) as { messages: LocalMessage[] }).messages.filter(
      (m) => m.id < 0,
    );

  it('marks a photo failed after reconnecting when the failure event was missed', async () => {
    // given
    jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
    jest.mocked(dmApi.image).mockResolvedValue(status(11, 'FAILED'));
    await openBeforeRender();
    await setup();
    await addLocal(pendingPhoto(-1, 11, 'p1'));
    await dropSocket();

    // when
    await openSocket();

    // then
    expect(jest.mocked(dmApi.image).mock.calls).toEqual([[11]]);
    expect(locals().map((m) => m.local)).toEqual(['failed']);
  });

  it('drops the local bubble when the photo was posted while disconnected', async () => {
    // given
    jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
    await openBeforeRender();
    await setup();
    await addLocal(pendingPhoto(-1, 11, 'p1'));
    await dropSocket();
    jest.mocked(dmApi.messagesAfter).mockResolvedValueOnce(page([mine(4, 'p1')]));
    jest.mocked(dmApi.image).mockResolvedValue(status(11, 'READY'));

    // when
    await openSocket();

    // then
    expect(locals()).toEqual([]);
    // 게시돼 로컬이 사라진 뒤에 확인하니 상태를 다시 묻지 않는다.
    expect(dmApi.image).not.toHaveBeenCalled();
  });

  it('checks pending photos when entering a room with a cache', async () => {
    // given
    jest.mocked(dmApi.messages).mockResolvedValue(page([message(3)]));
    jest.mocked(dmApi.image).mockResolvedValue(status(11, 'FAILED'));
    const first = await setup();
    await addLocal(pendingPhoto(-1, 11, 'p1'));
    first.unmount();

    // when
    await setup(true);

    // then
    expect(jest.mocked(dmApi.image).mock.calls).toEqual([[11]]);
    expect(locals().map((m) => m.local)).toEqual(['failed']);
  });
});
