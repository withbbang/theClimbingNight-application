import { act, fireEvent, screen } from 'expo-router/testing-library';

import { clearSessionCache } from '@/lib/query-client';
import { flush, mockServer, ok, renderApp, stackNames } from '@/test-utils/app';
import { FakeWebSocket } from '@/test-utils/fake-websocket';
import { press } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';
import type { DmMessageResponse, DmRoomResponse } from '@/types/api/dm';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

const ROOM = '/dm/rooms/1';
const MESSAGES = '/dm/rooms/1/messages?size=20';
const AFTER = (id: number) => `/dm/rooms/1/messages?after=${id}`;
const none = ok({ items: [], nextCursor: null });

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
const latest = (...items: DmMessageResponse[]) =>
  ok({ items: [...items].sort((a, b) => b.id - a.id), nextCursor: null });

const group: DmRoomResponse = {
  id: 1,
  type: 'GROUP',
  title: '주말 볼더링',
  members: [
    { ...me, lastReadMessageId: 5, active: true },
    { ...king, lastReadMessageId: 3, active: true },
  ],
  muted: false,
  myLastReadMessageId: 5,
};
const direct: DmRoomResponse = {
  ...group,
  type: 'DIRECT',
  title: null,
};

const blocked = {
  userId: 2,
  nickname: '클라이밍왕',
  profileImageUrl: null,
  blockedAt: '2026-11-24T00:00:00Z',
};

async function longPress(name: string | RegExp) {
  await fireEvent(screen.getByRole('button', { name }), 'longPress');
  await flush();
}

beforeEach(async () => {
  await clearSessionCache();
});

it('deletes my message for everyone', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { sender: me, body: '제가 쓴 글' })),
    [AFTER(7)]: none,
    'DELETE /dm/messages/7': ok(null),
  });
  await renderApp('/dm/1');

  await longPress(/^별이, 제가 쓴 글/);
  await press('삭제');
  expect(screen.getByText('모두에게 삭제된 메시지로 보여요')).toBeOnTheScreen();
  await press('삭제 확정');

  expect(server.count('DELETE /dm/messages/7')).toBe(1);
  expect(screen.getByText('삭제된 메시지예요')).toBeOnTheScreen();
  expect(screen.queryByText('제가 쓴 글')).toBeNull();
});

it('reports someone else message then offers to block', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { body: '못된 말' })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
    'POST /reports': ok({ id: 1 }),
    'POST /blocks': ok(blocked),
  });
  await renderApp('/dm/1');

  await longPress(/^클라이밍왕, 못된 말/);
  expect(screen.queryByRole('button', { name: /님 차단$/ })).toBeNull();
  await press('신고');
  await fireEvent.press(screen.getByRole('radio', { name: '스팸·광고' }));
  await press('신고 보내기');

  const report = server.calls.find((call) => call.path === '/reports');
  expect(report?.body).toMatchObject({ targetType: 'DM_MESSAGE', targetId: 7, reason: 'SPAM' });
  expect(screen.getByText('신고를 접수했어요. 운영진이 확인할게요.')).toBeOnTheScreen();

  await press('계속');
  expect(screen.getByText(/클라이밍왕님을 차단할까요\?/)).toBeOnTheScreen();
  await press('차단 확정');

  expect(
    server.calls.find((call) => call.method === 'POST' && call.path === '/blocks')?.body,
  ).toEqual({
    userId: 2,
  });
});

it('collapses a blocked sender in a group and expands on press', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { body: '차단한 사람의 글' })),
    [AFTER(7)]: none,
    '/blocks': ok([blocked]),
  });
  await renderApp('/dm/1');
  await flush();

  expect(screen.queryByText('차단한 사람의 글')).toBeNull();
  await press('차단한 사용자의 메시지 · 보기');
  expect(screen.getByText('차단한 사람의 글')).toBeOnTheScreen();
});

it('blocks from a direct room and goes back to the list', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(direct),
    [MESSAGES]: latest(message(7, { body: '1대1 글' })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
    '/dm/rooms?size=20': ok({ items: [], nextCursor: null }),
    '/dm/unread-count': ok({ count: 0 }),
    'POST /blocks': ok(blocked),
  });
  const app = await renderApp('/dm');
  await act(async () => {
    require('expo-router').router.push('/dm/1');
  });
  await flush();

  await longPress(/^클라이밍왕, 1대1 글/);
  await press('클라이밍왕님 차단');
  await press('차단 확정');
  await flush();

  expect(server.count('POST /blocks')).toBe(1);
  expect(screen.queryByRole('header', { name: '클라이밍왕' })).toBeNull();
  expect(screen).toHavePathname('/dm');
  expect(stackNames(app)).toEqual(['(tabs)', 'dm/index']);
});

it('blocks from a 1:1 opened on the profile and takes the room and profile off the stack', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(direct),
    [MESSAGES]: latest(message(7, { body: '1대1 글' })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
    '/dm/rooms?size=20': none,
    '/dm/unread-count': ok({ count: 0 }),
    '/users/2/profile': ok({
      id: 2,
      nickname: '클라이밍왕',
      bio: null,
      profileImage: null,
      postCount: 0,
      mine: false,
    }),
    '/users/2/posts?size=18': none,
    'POST /dm/rooms/direct': ok(direct),
    'POST /blocks': ok(blocked),
  });
  const app = await renderApp('/users/2');
  await act(async () => fireEvent.press(screen.getByRole('button', { name: '메시지' })));
  await flush();
  await flush();
  expect(screen).toHavePathname('/dm/1');

  await longPress(/^클라이밍왕, 1대1 글/);
  await press('클라이밍왕님 차단');
  await press('차단 확정');
  await flush();

  expect(screen).toHavePathname('/dm');
  expect(stackNames(app)).toEqual(['(tabs)', 'dm/index']);
});

it('shows a reported message as pending review when an updated event says it was hidden', async () => {
  await startAs('USER');
  const server = mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { body: '못된 말' })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
    'POST /reports': ok({ id: 1 }),
  });
  await renderApp('/dm/1');
  await act(async () => FakeWebSocket.last().open());
  await flush();
  const pulls = server.count(MESSAGES);

  await longPress(/^클라이밍왕, 못된 말/);
  await press('신고');
  await fireEvent.press(screen.getByRole('radio', { name: '스팸·광고' }));
  await press('신고 보내기');
  await flush();
  // 신고가 쌓여 서버가 바로 가렸다. 최신 페이지를 다시 받지 않고 이벤트로 안다.
  await act(async () =>
    FakeWebSocket.last().message({
      type: 'dm.message.updated',
      data: { roomId: 1, message: message(7, { status: 'HIDDEN_PENDING', body: null }) },
    }),
  );
  await flush();

  expect(screen.getByText('운영진 확인 중인 메시지예요')).toBeOnTheScreen();
  expect(screen.queryByText('못된 말')).toBeNull();
  expect(server.count(MESSAGES)).toBe(pulls);
});

it('has no menu for deleted messages', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { status: 'DELETED', body: null })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
  });
  await renderApp('/dm/1');
  await fireEvent(screen.getByLabelText(/삭제된 메시지예요/), 'longPress');
  await flush();
  expect(screen.queryByRole('button', { name: '신고' })).toBeNull();
});

it('opens the menu with the accessibility action', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { body: '접근성 글' })),
    [AFTER(7)]: none,
    '/blocks': ok([]),
  });
  await renderApp('/dm/1');

  await fireEvent(
    screen.getByRole('button', { name: /^클라이밍왕, 접근성 글/ }),
    'accessibilityAction',
    {
      nativeEvent: { actionName: 'longpress' },
    },
  );
  await flush();

  expect(screen.getByRole('button', { name: '신고' })).toBeOnTheScreen();
});

it('does not ask to block an already blocked sender after reporting', async () => {
  await startAs('USER');
  mockServer({
    [ROOM]: ok(group),
    [MESSAGES]: latest(message(7, { body: '차단한 사람의 글' })),
    [AFTER(7)]: none,
    '/blocks': ok([blocked]),
    'POST /reports': ok({ id: 1 }),
  });
  await renderApp('/dm/1');
  await flush();
  await press('차단한 사용자의 메시지 · 보기');
  await longPress(/^클라이밍왕, 차단한 사람의 글/);
  await press('신고');
  await fireEvent.press(screen.getByRole('radio', { name: '스팸·광고' }));
  await press('신고 보내기');

  expect(screen.getByRole('button', { name: '닫기' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: '계속' })).toBeNull();
});
