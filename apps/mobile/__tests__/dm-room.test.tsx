import { AppState } from 'react-native';

import { launchImageLibraryAsync, type ImagePickerAsset } from 'expo-image-picker';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { forgetDmRoom } from '@/hooks/use-dm';
import { putFile } from '@/lib/upload-media';
import { prepareDmPhoto } from '@/lib/upload-photos';
import { visibleDmRoom } from '@/lib/dm-visible-room';
import { clearSessionCache, queryClient } from '@/lib/query-client';
import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { FakeWebSocket } from '@/test-utils/fake-websocket';
import { press, type } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';
import type { DmImageResponse, DmMessageResponse, DmRoomResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
// 사진은 화면에 그리는 값(source·placeholder·blurRadius)만 본다.
jest.mock('expo-image', () => ({
  Image: (props: object) =>
    jest.requireActual('react').createElement('Image', { ...props, testID: 'expo-image' }),
}));
jest.mock('@/lib/apply-filter', () => ({ writeSrgbJpeg: jest.fn() }));
jest.mock('@/lib/upload-photos', () => ({
  ...jest.requireActual('@/lib/upload-photos'),
  prepareDmPhoto: jest.fn(),
  deleteQuietly: jest.fn(),
}));
jest.mock('@/lib/upload-media', () => ({ putFile: jest.fn() }));

// 방 정보 화면은 뒤 태스크에서 만든다. 라우트가 생길 때까지 이동 호출만 확인한다.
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

const ROOM = '/dm/rooms/1';
const MESSAGES = '/dm/rooms/1/messages?size=20';
const SEND = 'POST /dm/rooms/1/messages';

const me = { id: 1, nickname: '별이', avatarUrl: null };
const king = { id: 2, nickname: '클라이밍왕', avatarUrl: null };

const message = (id: number, over: Partial<DmMessageResponse> = {}): DmMessageResponse => ({
  id,
  roomId: 1,
  type: 'TEXT',
  sender: king,
  body: `메시지 ${id}`,
  system: null,
  status: 'VISIBLE',
  clientMessageId: null,
  createdAt: '2026-11-24T02:00:00Z',
  image: null,
  ...over,
});

const group: DmRoomResponse = {
  id: 1,
  type: 'GROUP',
  title: '주말 볼더링',
  members: [
    { ...me, lastReadMessageId: 5, active: true },
    { ...king, lastReadMessageId: 3, active: true },
    { id: 3, nickname: '벽돌', avatarUrl: null, lastReadMessageId: 4, active: true },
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

/** 최신에서 과거 순으로 준다. */
const latest = (...items: DmMessageResponse[]) =>
  ok({ items: [...items].sort((a, b) => b.id - a.id), nextCursor: null });
const after = (id: number) => `/dm/rooms/1/messages?after=${id}`;
const none = ok({ items: [], nextCursor: null });

/** 루트의 useDmRealtime이 만든 연결을 연다. */
async function openSocket() {
  await act(async () => FakeWebSocket.last().open());
  await flush();
}

beforeEach(async () => {
  mockPush.mockClear();
  await clearSessionCache();
});

it('shows messages, system lines and day lines', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(
      message(1, { body: '어제 잘 들어갔어요?', createdAt: '2026-11-23T05:00:00Z' }),
      message(2, {
        type: 'SYSTEM',
        sender: null,
        body: null,
        system: {
          kind: 'INVITED',
          actor: king,
          targets: [{ id: 3, nickname: '벽돌', avatarUrl: null }],
          title: null,
        },
      }),
      message(3, { body: '내일 몇 시에 가요?' }),
    ),
    [after(3)]: none,
  });

  // when
  await renderApp('/dm/1');

  // then
  expect(screen.getByText('주말 볼더링')).toBeOnTheScreen();
  expect(screen.getByText('11월 23일(월)')).toBeOnTheScreen();
  expect(screen.getByText('11월 24일(화)')).toBeOnTheScreen();
  expect(screen.getByText('어제 잘 들어갔어요?')).toBeOnTheScreen();
  expect(screen.getByText('클라이밍왕님이 벽돌님을 초대했어요')).toBeOnTheScreen();
  expect(screen.getByText('내일 몇 시에 가요?')).toBeOnTheScreen();
});

it('shows how many members have not read my message in a group', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3), message(5, { sender: me, body: '7시요' })),
    [after(5)]: none,
  });

  // when
  await renderApp('/dm/1');

  // then
  expect(screen.getByText('2')).toBeOnTheScreen();
  expect(screen.getByLabelText(/^별이, 7시요, .*, 안 읽은 2명$/)).toBeOnTheScreen();
});

it('shows the status texts of deleted and hidden messages', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(
      message(1, { status: 'DELETED', body: null }),
      message(2, { status: 'HIDDEN_PENDING', body: null }),
      message(3, { status: 'HIDDEN', body: null }),
    ),
    [after(3)]: none,
  });

  // when
  await renderApp('/dm/1');

  // then
  expect(screen.getByText('삭제된 메시지예요')).toBeOnTheScreen();
  expect(screen.getByText('운영진 확인 중인 메시지예요')).toBeOnTheScreen();
  expect(screen.getByText('운영진이 가린 메시지예요')).toBeOnTheScreen();
});

it('shows my bubble after sending', async () => {
  // given
  await startAs('USER');
  let saved: DmMessageResponse | null = null;
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
    [SEND]: () => {
      const request = server.calls.at(-1)?.body as { clientMessageId: string; body: string };
      saved = message(6, {
        sender: me,
        body: request.body,
        clientMessageId: request.clientMessageId,
      });
      return ok(saved);
    },
  });
  await renderApp('/dm/1');

  // when
  await type('메시지 입력', '  7시에 봐요  ');
  await press('보내기');
  await flush();

  // then
  const sent = server.calls.find((call) => call.method === 'POST');
  expect(sent?.body).toEqual({
    clientMessageId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    body: '7시에 봐요',
  });
  expect(screen.getAllByText('7시에 봐요')).toHaveLength(1);
  expect(screen.getByLabelText('메시지 입력')).toHaveDisplayValue('');
  expect(saved).not.toBeNull();
});

it('keeps the send button off while the input is blank', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');

  // when
  await type('메시지 입력', '   ');
  await act(async () => fireEvent.press(screen.getByRole('button', { name: '보내기' })));

  // then
  expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled();
  expect(server.count(SEND)).toBe(0);
});

it('shows the server message and a failed bubble when sending is refused', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(direct),
    [MESSAGES]: latest(message(2)),
    [after(2)]: none,
    [SEND]: fail(403, 'DM_CANNOT_SEND', '메시지를 보낼 수 없는 대화방입니다.'),
  });
  await renderApp('/dm/1');
  expect(screen.getByRole('header', { name: '클라이밍왕' })).toBeOnTheScreen();

  // when
  await type('메시지 입력', '안녕하세요');
  await press('보내기');
  await flush();

  // then
  expect(screen.getByText('메시지를 보낼 수 없는 대화방입니다.')).toBeOnTheScreen();
  expect(
    screen.getByRole('button', { name: /^별이, 안녕하세요, .*, 보내지 못했어요$/ }),
  ).toBeOnTheScreen();

  // when
  await press(/보내지 못했어요$/);

  // then
  expect(screen.getByRole('button', { name: '다시 보내기' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: '삭제' })).toBeOnTheScreen();

  // when
  await press('다시 보내기');
  await flush();

  // then
  const posts = server.calls.filter((call) => call.method === 'POST');
  expect(posts).toHaveLength(2);
  expect(posts[1].body).toEqual(posts[0].body);
});

it('removes a failed bubble when deleted', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(direct),
    [MESSAGES]: latest(message(2)),
    [after(2)]: none,
    [SEND]: fail(403, 'DM_CANNOT_SEND', '메시지를 보낼 수 없는 대화방입니다.'),
  });
  await renderApp('/dm/1');
  await type('메시지 입력', '안녕하세요');
  await press('보내기');
  await flush();
  await press(/보내지 못했어요$/);

  // when
  await press('삭제');

  // then
  expect(screen.queryByText('안녕하세요')).toBeNull();
  expect(screen.queryByText('메시지를 보낼 수 없는 대화방입니다.')).toBeNull();
});

it('shows a notice when the room is not found', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: fail(404, 'DM_ROOM_NOT_FOUND', '대화방을 찾을 수 없습니다.'),
    [MESSAGES]: fail(404, 'DM_ROOM_NOT_FOUND', '대화방을 찾을 수 없습니다.'),
  });

  // when
  await renderApp('/dm/1');

  // then
  expect(screen.getByText('대화방을 찾을 수 없어요')).toBeOnTheScreen();
});

it('receives new messages every 10 seconds while the connection is not open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: ok({ items: [message(4, { body: '저 도착했어요' })], nextCursor: null }),
    [after(4)]: none,
  });
  await renderApp('/dm/1');
  await act(async () => {
    await jest.advanceTimersByTimeAsync(9000);
  });
  expect(server.count(after(3))).toBe(0);

  // when
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  await flush();

  // then
  expect(screen.getByText('저 도착했어요')).toBeOnTheScreen();
  expect(server.count(after(3))).toBe(1);
});

it('shows a new message from a created event without polling', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  const pulls = server.count(after(3));

  // when
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.created',
      data: { roomId: 1, message: message(4, { body: '저 도착했어요' }) },
    }),
  );
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });

  // then
  expect(screen.getByText('저 도착했어요')).toBeOnTheScreen();
  expect(server.count(after(3))).toBe(pulls);
  expect(server.count(after(4))).toBe(0);
});

it('shows a message the sender deleted from an updated event', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3, { body: '곧 지울 글' })),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  expect(screen.getByText('곧 지울 글')).toBeOnTheScreen();

  // when
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.updated',
      data: { roomId: 1, message: message(3, { status: 'DELETED', body: null }) },
    }),
  );
  await flush();

  // then
  expect(screen.getByText('삭제된 메시지예요')).toBeOnTheScreen();
  expect(screen.queryByText('곧 지울 글')).toBeNull();
});

it('fixes a message deleted while disconnected when the connection opens again', async () => {
  // given
  await startAs('USER');
  let deleted = false;
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: () =>
      latest(message(3, deleted ? { status: 'DELETED', body: null } : { body: '곧 지울 글' })),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  expect(screen.getByText('곧 지울 글')).toBeOnTheScreen();

  // when
  // 폰을 잠가 연결이 끊긴 사이 상대가 지웠다. updated 이벤트는 받지 못했다.
  await act(async () => FakeWebSocket.last().close(1006));
  deleted = true;
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  await openSocket();

  // then
  expect(screen.getByText('삭제된 메시지예요')).toBeOnTheScreen();
  expect(screen.queryByText('곧 지울 글')).toBeNull();
});

it('lowers the unread reader count missed while disconnected when the connection opens again', async () => {
  // given
  await startAs('USER');
  let kingRead = 3;
  const server = mockServer({
    [ROOM]: () =>
      ok({
        ...group,
        members: group.members.map((member) =>
          member.id === king.id ? { ...member, lastReadMessageId: kingRead } : member,
        ),
      }),
    [MESSAGES]: latest(message(3), message(5, { sender: me, body: '7시요' })),
    [after(5)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  expect(screen.getByText('2')).toBeOnTheScreen();
  const roomFetches = server.count(ROOM);

  // when
  // 끊긴 사이 클라이밍왕이 읽었다. room.read 이벤트는 받지 못했다.
  await act(async () => FakeWebSocket.last().close(1006));
  kingRead = 5;
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  await openSocket();

  // then
  expect(server.count(ROOM)).toBe(roomFetches + 1);
  expect(screen.queryByText('2')).toBeNull();
  expect(screen.getByText('1')).toBeOnTheScreen();
});

it('refetches the room info every 30 seconds while the connection is not open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  expect(server.count(ROOM)).toBe(1);

  // when
  // 연결이 막혀 읽음 이벤트가 오지 않으니 안 읽은 사람 수를 주기로 맞춘다.
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  await flush();

  // then
  expect(server.count(ROOM)).toBe(2);
});

it('does not refetch the room info while the connection is open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  const fetched = server.count(ROOM);

  // when
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  await flush();

  // then
  expect(server.count(ROOM)).toBe(fetched);
});

it('lowers the unread reader count when a member reads my message', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3), message(5, { sender: me, body: '7시요' })),
    [after(5)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  expect(screen.getByText('2')).toBeOnTheScreen();

  // when
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.room.read',
      data: { roomId: 1, userId: 2, lastReadMessageId: 5 },
    }),
  );
  await flush();

  // then
  expect(screen.queryByText('2')).toBeNull();
  expect(screen.getByText('1')).toBeOnTheScreen();
});

it('marks the room as visible only while it is focused', async () => {
  // given
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
  });

  // when
  await renderApp('/dm/1');

  // then
  expect(visibleDmRoom()).toBe(1);

  // when
  await act(async () => router.push('/dm'));
  await flush();

  // then
  expect(visibleDmRoom()).toBeNull();

  // when
  await act(async () => router.back());
  await flush();

  // then
  expect(visibleDmRoom()).toBe(1);
});

it('retries a failed read without new messages', async () => {
  // given
  await startAs('USER');
  let readFails = true;
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    'PUT /dm/rooms/1/read': () =>
      readFails ? fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.') : ok(null),
  });
  await renderApp('/dm/1');
  await act(async () =>
    fireEvent.scroll(screen.getByLabelText('메시지'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 0 },
        contentSize: { width: 400, height: 300 },
        layoutMeasurement: { width: 400, height: 900 },
      },
    }),
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);

  // when
  readFails = false;
  await act(async () => {
    await jest.advanceTimersByTimeAsync(4500);
  });

  // then
  const reads = server.calls.filter((call) => call.method === 'PUT');
  expect(reads.map((call) => call.body)).toEqual([
    { lastReadMessageId: 5 },
    { lastReadMessageId: 5 },
  ]);
});

it('stops receiving while another screen is on top and catches up on return', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
  });
  await renderApp('/dm/1');

  // when
  await act(async () => router.push('/dm'));
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(9000);
  });

  // then
  expect(server.count(after(3))).toBe(0);

  // when
  expect(screen).toHavePathname('/dm');
  await act(async () => router.back());
  await flush();
  expect(screen).toHavePathname('/dm/1');

  // then
  expect(server.count(after(3))).toBe(1);
});

it('marks the newest visible message as read', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    'PUT /dm/rooms/1/read': ok(null),
  });

  await renderApp('/dm/1');

  // when
  // Jest에는 실제 레이아웃이 없어 기기와 달리 그린 직후 보인 줄을 계산하지 못한다. 스크롤로 다시 계산하게 한다.
  await act(async () =>
    fireEvent.scroll(screen.getByLabelText('메시지'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 0 },
        contentSize: { width: 400, height: 300 },
        layoutMeasurement: { width: 400, height: 900 },
      },
    }),
  );
  // 보인 줄을 알리기까지 250ms, 읽음을 묶는 1초를 기다린다.
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });

  // then
  const reads = server.calls.filter((call) => call.method === 'PUT');
  expect(reads).toEqual([
    { method: 'PUT', path: '/dm/rooms/1/read', body: { lastReadMessageId: 5 } },
  ]);
});

async function scrollMessages() {
  await act(async () =>
    fireEvent.scroll(
      screen
        .getAllByLabelText('메시지', { hidden: true })
        .find((element) => element.props.onViewableItemsChanged) ?? screen.getByLabelText('메시지'),
      {
        nativeEvent: {
          contentOffset: { x: 0, y: 0 },
          contentSize: { width: 400, height: 300 },
          layoutMeasurement: { width: 400, height: 900 },
        },
      },
    ),
  );
}

it('does not send a read for messages shown while another screen is on top', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
    'PUT /dm/rooms/1/read': ok(null),
  });
  await renderApp('/dm/1');
  await act(async () => router.push('/dm'));
  await flush();

  // when
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });

  // then
  expect(server.count('PUT /dm/rooms/1/read')).toBe(0);

  // when
  await act(async () => router.back());
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });

  // then
  expect(server.calls.filter((call) => call.method === 'PUT').map((call) => call.body)).toEqual([
    { lastReadMessageId: 5 },
  ]);
});

it('does not flush a pending read to a room that was left', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
    'PUT /dm/rooms/1/read': ok(null),
  });
  await renderApp('/dm/1');
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });

  // when
  await act(async () => {
    forgetDmRoom(queryClient, 1);
    router.replace('/dm');
  });
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(3000);
  });

  // then
  expect(server.count('PUT /dm/rooms/1/read')).toBe(0);
});

it('opens the room info from the header', async () => {
  // given
  await startAs('USER');
  mockServer({ [ROOM]: ok(group), [MESSAGES]: latest(message(3)), [after(3)]: none });
  await renderApp('/dm/1');

  // then
  expect(screen.getByRole('header', { name: '주말 볼더링, 3명' })).toBeOnTheScreen();

  // when
  await act(async () => fireEvent.press(screen.getByRole('button', { name: '대화방 정보' })));

  // then
  expect(mockPush).toHaveBeenCalledWith('/dm/1/info');
});

it('keeps a hide that arrived while the latest page was loading', async () => {
  // given
  await startAs('USER');
  let release: (() => void) | null = null;
  let pages = 0;
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: () => {
      pages += 1;
      const reply = latest(message(3, { body: '가려질 글' }));
      // 다시 연결 때 받는 최신 페이지는 HIDDEN 이벤트보다 늦게 도착한다.
      return pages === 1 ? reply : new Promise((resolve) => (release = () => resolve(reply)));
    },
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  await act(async () => FakeWebSocket.last().close(1006));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  await openSocket();
  expect(release).not.toBeNull();

  // when
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.updated',
      data: { roomId: 1, message: message(3, { status: 'HIDDEN', body: null }) },
    }),
  );
  await flush();
  expect(screen.getByText('운영진이 가린 메시지예요')).toBeOnTheScreen();
  await act(async () => release?.());
  await flush();

  // then
  expect(screen.getByText('운영진이 가린 메시지예요')).toBeOnTheScreen();
  expect(screen.queryByText('가려질 글')).toBeNull();
  const cached = queryClient.getQueryData<{ messages: DmMessageResponse[] }>(['dm', 'messages', 1]);
  expect(cached?.messages.find((item) => item.id === 3)?.status).toBe('HIDDEN');
});

/** 앱을 뒤로 보냈다가 앞으로 가져온다. useDmRealtime이 연결을 닫았다가 새로 만든다. */
async function backgroundAndReturn() {
  const listen = jest.mocked(AppState.addEventListener);
  const emit = (state: string) =>
    listen.mock.calls.forEach(([type, on]) => type === 'change' && on(state as 'active'));
  await act(async () => emit('background'));
  await flush();
  await act(async () => emit('active'));
  await flush();
}

it('catches up once when the app returns to the foreground', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  const pulls = server.count(after(3));
  const pages = server.count(MESSAGES);

  // when
  await backgroundAndReturn();
  await openSocket();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(3000);
  });

  // then
  expect(server.count(after(3))).toBe(pulls + 1);
  expect(server.count(MESSAGES)).toBe(pages + 1);
});

it('still catches up when the connection does not open after returning to the foreground', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
  });
  await renderApp('/dm/1');
  await openSocket();
  const pulls = server.count(after(3));
  const pages = server.count(MESSAGES);

  // when
  await backgroundAndReturn();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10_000);
  });
  await flush();

  // then
  expect(server.count(after(3))).toBe(pulls + 1);
  expect(server.count(MESSAGES)).toBe(pages + 1);
});

it('refetches the badge once for a read while the connection is open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    '/dm/unread-count': ok({ count: 0 }),
    'PUT /dm/rooms/1/read': ok(null),
  });
  await renderApp('/dm/1');
  await openSocket();
  const badges = server.count('/dm/unread-count');

  // when
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
  // 서버는 읽은 사람의 연결에도 dm.room.read를 보낸다.
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.room.read',
      data: { roomId: 1, userId: 1, lastReadMessageId: 5 },
    }),
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(3000);
  });

  // then
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);
  expect(server.count('/dm/unread-count')).toBe(badges + 1);
});

it('refetches the badge after a read while the connection is not open', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    '/dm/unread-count': ok({ count: 0 }),
    'PUT /dm/rooms/1/read': ok(null),
  });
  await renderApp('/dm/1');
  const badges = server.count('/dm/unread-count');

  // when
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });

  // then
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);
  expect(server.count('/dm/unread-count')).toBe(badges + 1);
});

it('clears the send error when the failed message turns out to be saved', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(3)),
    [after(3)]: none,
    [SEND]: fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.'),
  });
  await renderApp('/dm/1');
  await openSocket();
  await type('메시지 입력', '7시에 봐요');
  await press('보내기');
  await flush();
  expect(screen.getByText('잠시 후 다시 시도해 주세요.')).toBeOnTheScreen();
  const request = server.calls.find((call) => call.method === 'POST')?.body as {
    clientMessageId: string;
  };

  // when
  // 응답만 잃었고 서버는 저장했다. 같은 clientMessageId의 created가 온다.
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.created',
      data: {
        roomId: 1,
        message: message(4, {
          sender: me,
          body: '7시에 봐요',
          clientMessageId: request.clientMessageId,
        }),
      },
    }),
  );
  await flush();

  // then
  expect(screen.getAllByText('7시에 봐요')).toHaveLength(1);
  expect(screen.queryByText(/보내지 못했어요$/)).toBeNull();
  expect(screen.queryByText('잠시 후 다시 시도해 주세요.')).toBeNull();
});

it('cancels read retries after leaving the room', async () => {
  // given
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4), message(5)),
    [after(5)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
    'PUT /dm/rooms/1/read': fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.'),
  });
  await renderApp('/dm/1');
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);

  // when
  await act(async () => router.replace('/dm'));
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });

  // then
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);
});

it('sends a read seen during a retry wait when leaving the room', async () => {
  // given
  await startAs('USER');
  let puts = 0;
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4)),
    [after(4)]: none,
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
    'PUT /dm/rooms/1/read': () =>
      ++puts === 1 ? fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.') : ok(null),
  });
  await renderApp('/dm/1');
  await openSocket();
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);
  // 4가 실패해 2초 뒤 재시도를 기다리는 사이 5를 본다.
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.created',
      data: { roomId: 1, message: message(5) },
    }),
  );
  await flush();
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });

  // when
  await act(async () => router.replace('/dm'));
  await flush();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });

  // then
  expect(server.calls.filter((call) => call.method === 'PUT').map((call) => call.body)).toEqual([
    { lastReadMessageId: 4 },
    { lastReadMessageId: 5 },
  ]);
});

it('retries a newer read after the first retry delay even if an older read failed meanwhile', async () => {
  // given
  await startAs('USER');
  const refused = fail(500, 'INTERNAL_ERROR', '잠시 후 다시 시도해 주세요.');
  let release: (() => void) | null = null;
  const server = mockServer({
    [ROOM]: ok({ ...group, myLastReadMessageId: 3 }),
    [MESSAGES]: latest(message(3), message(4)),
    [after(4)]: none,
    'PUT /dm/rooms/1/read': () =>
      release === null ? new Promise((resolve) => (release = () => resolve(refused))) : refused,
  });
  await renderApp('/dm/1');
  await openSocket();
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
  expect(server.count('PUT /dm/rooms/1/read')).toBe(1);
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.created',
      data: { roomId: 1, message: message(5) },
    }),
  );
  await flush();
  await scrollMessages();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });

  // when
  // 4를 보낸 요청이 실패하는 사이 5를 보낼 예약이 이미 있다. 이 실패는 재시도 횟수를 쓰지 않는다.
  await act(async () => release?.());
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(server.count('PUT /dm/rooms/1/read')).toBe(2);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2100);
  });

  // then
  expect(server.calls.filter((call) => call.method === 'PUT').map((call) => call.body)).toEqual([
    { lastReadMessageId: 4 },
    { lastReadMessageId: 5 },
    { lastReadMessageId: 5 },
  ]);
});

describe('photos', () => {
  const PHOTO_ROOM = '/dm/rooms/7';
  const PHOTO_MESSAGES = '/dm/rooms/7/messages?size=20';
  const START = 'POST /dm/rooms/7/images';
  const HIDDEN = { includeHiddenElements: true };
  const pick = launchImageLibraryAsync as jest.Mock;
  const prepare = prepareDmPhoto as jest.Mock;
  const put = putFile as jest.Mock;

  const photoRoom: DmRoomResponse = { ...group, id: 7 };
  const img = (mediaId: number): DmImageResponse => ({
    mediaId,
    width: 1080,
    height: 810,
    largeUrl: `https://r2.test/dm/${mediaId}/l.webp?X-Amz-Signature=s`,
    smallUrl: `https://r2.test/dm/${mediaId}/s.webp?X-Amz-Signature=s`,
    urlExpiresAt: '2026-12-01T04:00:00Z',
  });
  const photoMessage = (id: number, over: Partial<DmMessageResponse> = {}) =>
    message(id, { roomId: 7, type: 'IMAGE', body: null, image: img(31), ...over });
  const asset = (n: number): ImagePickerAsset => ({
    uri: `file:///picked/${n}.jpg`,
    width: 4000,
    height: 3000,
  });

  /** 시작 요청마다 mediaId 31, 32, …를 내준다. */
  function startReplies() {
    let next = 31;
    return () => {
      const mediaId = next;
      next += 1;
      return ok({
        mediaId,
        status: 'UPLOADING',
        url: `https://r2.test/uploads/${mediaId}.jpg`,
        headers: { 'Content-Type': 'image/jpeg' },
        expiresAt: '2026-12-01T03:15:00Z',
      });
    };
  }
  const processing = (mediaId: number) =>
    ok({ mediaId, status: 'PROCESSING', messageId: null, image: null });

  /** 사진 큐가 끝까지 돌게 한다. */
  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5);
      });
    }
    await flush();
  }

  const photos = () => screen.queryAllByTestId('expo-image', HIDDEN);

  beforeEach(() => {
    pick.mockReset();
    prepare.mockReset().mockImplementation(async (picked: { uri: string }) => ({
      kind: 'photo',
      uri: picked.uri.replace('picked', 'cache'),
      width: 2048,
      height: 1536,
      byteSize: 1000,
      contentType: 'image/jpeg',
    }));
    put.mockReset().mockResolvedValue(undefined);
  });

  it('sends picked photos one by one with a pending bubble each', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
      [START]: startReplies(),
      'POST /dm/images/31/complete': processing(31),
      'POST /dm/images/32/complete': processing(32),
    });
    pick.mockResolvedValue({ canceled: false, assets: [asset(1), asset(2)] });
    await renderApp('/dm/7');

    // when
    await press('사진 보내기');

    // then
    expect(pick).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      orderedSelection: true,
      quality: 1,
    });
    expect(screen.getAllByLabelText(/^별이, 사진 보내는 중, /)).toHaveLength(2);
    expect(photos().map((photo) => photo.props.blurRadius)).toEqual([
      expect.any(Number),
      expect.any(Number),
    ]);

    // when
    await settle();

    // then
    const posts = server.calls.filter((call) => call.method === 'POST').map((call) => call.path);
    expect(posts).toEqual([
      '/dm/rooms/7/images',
      '/dm/images/31/complete',
      '/dm/rooms/7/images',
      '/dm/images/32/complete',
    ]);
    expect(screen.getAllByLabelText(/^별이, 사진 보내는 중, /)).toHaveLength(2);
  });

  it('turns the pending bubble into the photo when the server message arrives', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
      [START]: startReplies(),
      'POST /dm/images/31/complete': processing(31),
    });
    pick.mockResolvedValue({ canceled: false, assets: [asset(1)] });
    await renderApp('/dm/7');
    await openSocket();
    await press('사진 보내기');
    await settle();
    const start = server.calls.find((call) => call.path === '/dm/rooms/7/images');
    const { clientMessageId } = start?.body as { clientMessageId: string };

    // when
    await act(async () =>
      FakeWebSocket.last().message({
        type: 'dm.message.created',
        data: { roomId: 7, message: photoMessage(6, { sender: me, clientMessageId }) },
      }),
    );
    await flush();

    // then
    expect(screen.queryByLabelText(/사진 보내는 중/)).toBeNull();
    expect(screen.getByLabelText(/^별이, 사진을 보냈어요, /)).toBeOnTheScreen();
    expect(photos()).toHaveLength(1);
    expect(photos()[0].props.source).toEqual({
      uri: 'https://r2.test/dm/31/l.webp?X-Amz-Signature=s',
      cacheKey: 'dm-31-large',
    });
  });

  it('checks processing photos even when catching up fails', async () => {
    // given: 빈 곳 채우기는 계속 네트워크 오류다.
    await startAs('USER');
    const server = mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [START]: startReplies(),
      'POST /dm/images/31/complete': processing(31),
      'GET /dm/images/31': processing(31),
    });
    pick.mockResolvedValue({ canceled: false, assets: [asset(1)] });
    await renderApp('/dm/7');
    await press('사진 보내기');
    await settle();
    const checks = server.count('GET /dm/images/31');

    // when: 연결이 열리지 않아 10초마다 다시 받는다.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    await flush();

    // then
    expect(server.count(after(3).replace('rooms/1', 'rooms/7'))).toBeGreaterThan(0);
    expect(server.count('GET /dm/images/31')).toBeGreaterThan(checks);
  });

  it('retries or deletes a failed photo from its menu', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
      [START]: fail(403, 'DM_CANNOT_SEND', '메시지를 보낼 수 없는 대화방입니다.'),
    });
    pick.mockResolvedValue({ canceled: false, assets: [asset(1)] });
    await renderApp('/dm/7');
    await press('사진 보내기');
    await settle();
    const failed = screen.getByRole('button', { name: /^별이, 사진을 보내지 못했어요, / });
    expect(screen.getByText('메시지를 보낼 수 없는 대화방입니다.')).toBeOnTheScreen();

    // when
    await fireEvent(failed, 'longPress');
    await flush();

    // then
    expect(screen.getByRole('button', { name: '다시 보내기' })).toBeOnTheScreen();

    // when
    await press('다시 보내기');
    await settle();

    // then
    expect(server.count(START)).toBe(2);
    await fireEvent(
      screen.getByRole('button', { name: /^별이, 사진을 보내지 못했어요, / }),
      'longPress',
    );
    await flush();

    // when
    await press('삭제');

    // then
    expect(screen.queryByLabelText(/사진을 보내지 못했어요/)).toBeNull();
    expect(photos()).toHaveLength(0);
  });

  it('opens a photo full screen and closes it', async () => {
    // given
    await startAs('USER');
    mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(photoMessage(3)),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
    });
    await renderApp('/dm/7');

    // when
    await fireEvent.press(screen.getByRole('button', { name: /^클라이밍왕, 사진을 보냈어요, / }));
    await flush();

    // then
    expect(screen.getByRole('button', { name: '닫기' })).toBeOnTheScreen();
    expect(photos()).toHaveLength(2);

    // when
    await press('닫기');

    // then
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
    expect(photos()).toHaveLength(1);
  });

  it('shows the status text instead of a photo under review', async () => {
    // given
    await startAs('USER');
    mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(photoMessage(3, { status: 'HIDDEN_PENDING', image: null })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
    });

    // when
    await renderApp('/dm/7');

    // then
    expect(screen.getByText('운영진 확인 중인 메시지예요')).toBeOnTheScreen();
    expect(photos()).toHaveLength(0);
  });

  it('sends nothing when picking is canceled', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
    });
    pick.mockResolvedValue({ canceled: true, assets: null });
    await renderApp('/dm/7');

    // when
    await press('사진 보내기');
    await settle();

    // then
    expect(server.calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    expect(screen.queryByLabelText(/사진 보내는 중/)).toBeNull();
  });

  it('shows an error when the photos cannot be picked', async () => {
    // given
    await startAs('USER');
    mockServer({
      [PHOTO_ROOM]: ok(photoRoom),
      [PHOTO_MESSAGES]: latest(message(3, { roomId: 7 })),
      [after(3).replace('rooms/1', 'rooms/7')]: none,
    });
    pick.mockRejectedValue(new Error('no access'));
    await renderApp('/dm/7');

    // when
    await press('사진 보내기');

    // then
    expect(
      screen.getByText('사진을 불러오지 못했어요. 다른 사진을 골라 주세요.'),
    ).toBeOnTheScreen();
  });
});
