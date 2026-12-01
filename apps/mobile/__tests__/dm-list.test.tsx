import { act, fireEvent, screen } from 'expo-router/testing-library';

import { clearSessionCache } from '@/lib/query-client';
import { flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { FakeWebSocket } from '@/test-utils/fake-websocket';
import { startAs } from '@/test-utils/session';
import type { DmMessageResponse, DmRoomSummaryResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

// 새 대화 화면은 뒤 태스크에서 만든다. 라우트가 생길 때까지 이동 호출만 확인한다.
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    useRouter: () => {
      const router = actual.useRouter();
      return { ...router, push: (href: string) => (mockPush(href), router.push(href)) };
    },
  };
});

const ROOMS = '/dm/rooms?size=20';
const UNREAD = '/dm/unread-count';

const message = (over: Partial<DmMessageResponse>): DmMessageResponse => ({
  id: 1,
  roomId: 1,
  type: 'TEXT',
  sender: { id: 2, nickname: '벽돌', avatarUrl: null },
  body: '그럼 7시에',
  system: null,
  status: 'VISIBLE',
  clientMessageId: null,
  createdAt: '2026-11-24T02:00:00Z',
  image: null,
  ...over,
});

const room = (over: Partial<DmRoomSummaryResponse>): DmRoomSummaryResponse => ({
  id: 1,
  type: 'DIRECT',
  title: null,
  memberCount: 2,
  members: [{ id: 2, nickname: '클라이밍왕', avatarUrl: null }],
  lastMessage: message({ body: '내일 몇 시에 가요?', createdAt: '2026-11-24T00:00:00Z' }),
  unreadCount: 2,
  muted: false,
  ...over,
});

const withdrawn = room({
  id: 2,
  members: [{ id: 5, nickname: null, avatarUrl: null }],
  lastMessage: message({ id: 9, roomId: 2, body: '안녕', createdAt: '2026-11-23T05:00:00Z' }),
  unreadCount: 0,
});
const group = room({
  id: 3,
  type: 'GROUP',
  memberCount: 5,
  members: ['가', '나', '다', '라'].map((nickname, i) => ({
    id: 10 + i,
    nickname,
    avatarUrl: null,
  })),
  lastMessage: message({ id: 20, roomId: 3, body: '그럼 7시에' }),
  unreadCount: 120,
  muted: true,
});

beforeEach(async () => {
  mockPush.mockClear();
  await clearSessionCache();
});

it('lists rooms with names, previews, times and badges', async () => {
  // given
  await startAs('USER');
  mockServer({ [ROOMS]: ok({ items: [room({}), withdrawn, group], nextCursor: null }) });

  // when
  await renderApp('/dm');

  // then
  expect(screen.getByText('클라이밍왕')).toBeOnTheScreen();
  expect(screen.getByText('내일 몇 시에 가요?')).toBeOnTheScreen();
  expect(screen.getByText('오전 9:00')).toBeOnTheScreen();
  expect(screen.getByText('탈퇴한 사용자')).toBeOnTheScreen();
  expect(screen.getByText('어제')).toBeOnTheScreen();
  expect(screen.getByText('가, 나, 다 외 1명')).toBeOnTheScreen();
  expect(screen.getByText('벽돌: 그럼 7시에')).toBeOnTheScreen();
  expect(screen.getByText('99+')).toBeOnTheScreen();
  expect(screen.getByText('2')).toBeOnTheScreen();
});

it('does not hold the scroll position when a room moves to the top', async () => {
  // given
  await startAs('USER');
  mockServer({ [ROOMS]: ok({ items: [room({}), group], nextCursor: null }) });

  // when
  await renderApp('/dm');

  // then: FlashList는 기본으로 켜 두어 ScrollView에 minIndexForVisible을 넘긴다
  expect(screen.getByLabelText('대화 목록').props.maintainVisibleContentPosition).toBeUndefined();
});

it('shows the empty notice and opens a new conversation', async () => {
  // given
  await startAs('USER');
  mockServer({ [ROOMS]: ok({ items: [], nextCursor: null }) });
  await renderApp('/dm');

  // then
  expect(screen.getByText('아직 대화가 없어요')).toBeOnTheScreen();

  // when
  await act(async () => fireEvent.press(screen.getByRole('button', { name: '새 대화' })));

  // then
  expect(mockPush).toHaveBeenCalledWith('/dm/new');
});

it('opens the room when a row is pressed', async () => {
  // given
  await startAs('USER');
  mockServer({ [ROOMS]: ok({ items: [room({})], nextCursor: null }) });
  await renderApp('/dm');

  // when
  await act(async () => fireEvent.press(screen.getByText('클라이밍왕')));

  // then
  expect(mockPush).toHaveBeenCalledWith('/dm/1');
});

it('refreshes every 30 seconds while the connection is not open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({ [ROOMS]: ok({ items: [room({})], nextCursor: null }) });
  await renderApp('/dm');
  expect(server.count(ROOMS)).toBe(1);

  // when
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000);
  });

  // then
  expect(server.count(ROOMS)).toBe(1);

  // when
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000);
  });

  // then
  expect(server.count(ROOMS)).toBe(2);
});

it('does not poll while the connection is open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({ [ROOMS]: ok({ items: [room({})], nextCursor: null }) });
  await renderApp('/dm');

  // when
  await act(async () => FakeWebSocket.last().open());
  await flush();

  // then
  // 연결이 열리면 끊긴 사이를 맞추려고 한 번 다시 받는다.
  expect(server.count(ROOMS)).toBe(2);

  // when
  await act(async () => {
    await jest.advanceTimersByTimeAsync(60_000);
  });

  // then
  expect(server.count(ROOMS)).toBe(2);
});

describe('feed header button', () => {
  it('shows the unread count badge', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      [UNREAD]: ok({ count: 3 }),
    });

    // when
    await renderApp('/feed');

    // then
    expect(screen.getByRole('button', { name: '메시지, 안 읽은 메시지 3개' })).toBeOnTheScreen();
    // 수는 버튼 이름으로 읽히고 배지는 화면 읽기에서 빠진다.
    expect(screen.queryByText('3')).toBeNull();
    expect(screen.getByText('3', { includeHiddenElements: true })).toBeTruthy();
  });

  it('goes to the list when pressed', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      [UNREAD]: ok({ count: 0 }),
      [ROOMS]: ok({ items: [], nextCursor: null }),
    });
    await renderApp('/feed');

    // when
    await act(async () => fireEvent.press(screen.getByRole('button', { name: '메시지' })));
    await flush();

    // then
    expect(screen).toHavePathname('/dm');
  });

  it('is hidden when signed out', async () => {
    // given
    await startAs(null);
    mockServer({ '/posts?size=10': ok({ items: [], nextCursor: null }) });

    // when
    await renderApp('/feed');

    // then
    expect(screen.queryByRole('button', { name: /^메시지/ })).toBeNull();
  });
});
