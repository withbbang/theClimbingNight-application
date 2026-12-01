import { createElement, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dmKeys, useDmUnreadCount } from '@/hooks/use-dm';
import { DM_INVALIDATE_BATCH_MS, useDmRealtime } from '@/hooks/use-dm-realtime';
import { useDmSocketStatus } from '@/hooks/use-dm-socket-status';
import type { RoomMessages } from '@/hooks/use-room-messages';
import { dmApi } from '@/lib/dm-api';
import { sessionStore } from '@/lib/session-store';
import { FakeWebSocket } from '@/test-utils/fake-websocket';
import { tokens } from '@/test-utils/tokens';
import type { LocalMessage } from '@/lib/dm-messages';
import type { DmMessageResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('@/lib/dm-api', () => ({ dmApi: { unreadCount: jest.fn(), wsTicket: jest.fn() } }));

const message = (id: number): DmMessageResponse => ({
  id,
  roomId: 7,
  type: 'TEXT',
  sender: { id: 2, nickname: '벽돌', avatarUrl: null },
  body: `메시지 ${id}`,
  system: null,
  status: 'VISIBLE',
  clientMessageId: null,
  createdAt: '2026-11-24T02:00:00Z',
  image: null,
});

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
  jest.mocked(dmApi.unreadCount).mockResolvedValue({ count: 0 });
  await sessionStore.signOut();
  await sessionStore.signIn(tokens('1', 'USER'));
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
  const hook = await renderHook(
    () => {
      useDmRealtime();
      useDmUnreadCount();
      return useDmSocketStatus();
    },
    { wrapper },
  );
  await tick(10);
  return hook;
}

async function openSocket() {
  await act(async () => FakeWebSocket.last().open());
  await tick(10);
}

async function changeAppState(state: AppStateStatus) {
  await act(async () => appStateListeners.forEach((listener) => listener(state)));
  await tick(10);
}

it('connects when signed in and reports the socket status', async () => {
  // when
  const { result } = await setup();

  // then
  expect(FakeWebSocket.instances).toHaveLength(1);
  expect(result.current).toBe('connecting');

  // when
  await openSocket();

  // then
  expect(result.current).toBe('open');
});

it('does not connect when signed out', async () => {
  // given
  await sessionStore.signOut();

  // when
  const { result } = await setup();

  // then
  expect(FakeWebSocket.instances).toHaveLength(0);
  expect(result.current).toBe('idle');
});

it('refetches the badge every time the connection opens', async () => {
  // given
  await setup();
  expect(dmApi.unreadCount).toHaveBeenCalledTimes(1);

  // when
  await openSocket();

  // then
  expect(dmApi.unreadCount).toHaveBeenCalledTimes(2);
});

it('refetches the badge once for five messages within a second', async () => {
  // given
  await setup();
  await openSocket();
  const before = jest.mocked(dmApi.unreadCount).mock.calls.length;

  // when
  await act(async () => {
    for (let id = 10; id < 15; id += 1) {
      FakeWebSocket.last().message({
        type: 'dm.message.created',
        data: { roomId: 7, message: message(id) },
      });
      await jest.advanceTimersByTimeAsync(100);
    }
  });

  // then
  expect(dmApi.unreadCount).toHaveBeenCalledTimes(before);

  // when
  await tick(DM_INVALIDATE_BATCH_MS);

  // then
  expect(dmApi.unreadCount).toHaveBeenCalledTimes(before + 1);
});

it('closes the socket in the background and reconnects when the app comes back', async () => {
  // given
  const { result } = await setup();
  await openSocket();
  const first = FakeWebSocket.last();

  // when
  await changeAppState('background');

  // then
  expect(first.readyState).toBe(3);
  expect(result.current).toBe('idle');

  // when
  await changeAppState('active');

  // then
  expect(FakeWebSocket.instances).toHaveLength(2);
  expect(result.current).toBe('connecting');
});

it('closes the socket when signing out', async () => {
  // given
  const { result } = await setup();
  await openSocket();

  // when
  await act(async () => {
    await sessionStore.signOut();
  });

  // then
  expect(FakeWebSocket.last().readyState).toBe(3);
  expect(result.current).toBe('idle');
});

it('marks my processing photo as failed when dm.image.failed arrives on the socket', async () => {
  // given
  await setup();
  await openSocket();
  const processing: LocalMessage = {
    ...message(-1),
    type: 'IMAGE',
    sender: { id: 1, nickname: '별이', avatarUrl: null },
    body: null,
    clientMessageId: 'c1',
    local: 'processing',
    localImage: {
      uri: 'file:///a.jpg',
      width: 10,
      height: 10,
      progress: 1,
      mediaId: 11,
      assetUri: 'file:///a.heic',
    },
  };
  client.setQueryData<RoomMessages>(dmKeys.messages(7), {
    messages: [message(5), processing],
    cursor: null,
    syncedId: 5,
    syncedEpoch: 1,
  });

  // when
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.image.failed',
      data: { roomId: 7, mediaId: 11, clientMessageId: 'c1' },
    }),
  );

  // then
  const cached = client.getQueryData<RoomMessages>(dmKeys.messages(7));
  expect(cached?.messages.map((m) => m.local)).toEqual([undefined, 'failed']);
});
