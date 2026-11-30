import { createElement, type ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dmKeys, useDmRooms } from '@/hooks/use-dm';
import { useBlockUser } from '@/hooks/use-moderation';
import { dmApi } from '@/lib/dm-api';
import { moderationApi } from '@/lib/moderation-api';
import { sessionStore } from '@/lib/session-store';
import { tokens } from '@/test-utils/tokens';
import type { DmRoomSummaryResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('@/lib/haptics', () => ({ notifyError: jest.fn(), notifySuccess: jest.fn() }));
jest.mock('@/lib/dm-api', () => ({ dmApi: { rooms: jest.fn() } }));
jest.mock('@/lib/moderation-api', () => ({ moderationApi: { block: jest.fn() } }));

let client: QueryClient;
afterEach(() => client.clear());

async function setup<T>(hook: () => T) {
  await sessionStore.signOut();
  await sessionStore.signIn(tokens('1', 'MEMBER'));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return renderHook(hook, { wrapper });
}

const room = (id: number): DmRoomSummaryResponse => ({
  id,
  type: 'DIRECT',
  title: null,
  memberCount: 2,
  members: [],
  lastMessage: null,
  unreadCount: 0,
  muted: false,
});

beforeEach(() => jest.resetAllMocks());

it('pages the room list under dm/rooms with the cursor', async () => {
  jest
    .mocked(dmApi.rooms)
    .mockResolvedValueOnce({ items: [room(1)], nextCursor: 'c1' })
    .mockResolvedValueOnce({ items: [room(2)], nextCursor: null });

  const { result } = await setup(() => useDmRooms());
  await waitFor(() => expect(result.current.data).toHaveLength(1));
  expect(dmApi.rooms).toHaveBeenLastCalledWith(null);
  await act(async () => {
    await result.current.fetchNextPage();
  });

  await waitFor(() => expect(result.current.data?.map((r) => r.id)).toEqual([1, 2]));
  expect(dmApi.rooms).toHaveBeenLastCalledWith('c1');
  expect(client.getQueryData(dmKeys.rooms)).toBeDefined();
});

it('refetches the room list after a block succeeds', async () => {
  jest.mocked(dmApi.rooms).mockResolvedValue({ items: [room(1)], nextCursor: null });
  jest.mocked(moderationApi.block).mockResolvedValue({
    userId: 9,
    nickname: 'a',
    profileImageUrl: null,
    blockedAt: '2026-01-01T00:00:00Z',
  });

  const { result } = await setup(() => ({ rooms: useDmRooms(), block: useBlockUser() }));
  await waitFor(() => expect(result.current.rooms.data).toHaveLength(1));
  expect(dmApi.rooms).toHaveBeenCalledTimes(1);

  await act(async () => {
    await result.current.block.submit(9);
  });

  await waitFor(() => expect(dmApi.rooms).toHaveBeenCalledTimes(2));
});
