import { QueryClient, type QueryKey } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import type { RoomMessages } from '@/hooks/use-room-messages';
import { applyDmEvent } from '@/lib/dm-events';
import type { LocalMessage } from '@/lib/dm-messages';
import type { DmMessageResponse, DmRoomResponse } from '@/types/api/dm';
import type { DmEvent } from '@/types/api/dm-events';

const ROOM_ID = 7;
const MY_ID = 1;

const message = (id: number, over: Partial<LocalMessage> = {}): LocalMessage => ({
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

const room = (): DmRoomResponse => ({
  id: ROOM_ID,
  type: 'GROUP',
  title: null,
  members: [
    { id: MY_ID, nickname: '별이', avatarUrl: null, lastReadMessageId: 3, active: true },
    { id: 2, nickname: '벽돌', avatarUrl: null, lastReadMessageId: 3, active: true },
    { id: 3, nickname: '홀드요정', avatarUrl: null, lastReadMessageId: 3, active: true },
  ],
  muted: false,
  myLastReadMessageId: 3,
});

const created = (m: DmMessageResponse): DmEvent => ({
  type: 'dm.message.created',
  data: { roomId: m.roomId, message: m },
});

const updated = (m: DmMessageResponse): DmEvent => ({
  type: 'dm.message.updated',
  data: { roomId: m.roomId, message: m },
});

const read = (userId: number, lastReadMessageId: number): DmEvent => ({
  type: 'dm.room.read',
  data: { roomId: ROOM_ID, userId, lastReadMessageId },
});

let client: QueryClient;
let invalidated: QueryKey[];

const ctx = () => ({
  myId: MY_ID,
  invalidate: (key: QueryKey) => invalidated.push(key),
});

const cached = (roomId = ROOM_ID) => client.getQueryData<RoomMessages>(dmKeys.messages(roomId));

const seed = (messages: LocalMessage[], syncedId: number, syncedEpoch: number) =>
  client.setQueryData<RoomMessages>(dmKeys.messages(ROOM_ID), {
    messages,
    cursor: null,
    syncedId,
    syncedEpoch,
  });

beforeEach(() => {
  client = new QueryClient();
  invalidated = [];
});

afterEach(() => client.clear());

describe('dm.message.created', () => {
  it('leaves a room without cached messages alone but refreshes the list and badge', () => {
    // when
    applyDmEvent(client, created(message(10)), ctx());

    // then
    expect(cached()).toBeUndefined();
    expect(invalidated).toEqual([dmKeys.rooms, dmKeys.unreadCount]);
  });

  it('replaces my sending bubble with the created message only once', () => {
    // given
    const sending = message(-1, {
      sender: { id: MY_ID, nickname: '별이', avatarUrl: null },
      clientMessageId: 'c1',
      local: 'sending',
    });
    seed([message(5), sending], 5, 1);

    // when
    applyDmEvent(
      client,
      created(message(6, { sender: sending.sender, clientMessageId: 'c1' })),
      ctx(),
    );

    // then
    expect(cached()?.messages.map((m) => m.id)).toEqual([5, 6]);
    expect(cached()?.messages[1].local).toBeUndefined();
  });

  it('merges the message but leaves syncedId to REST catch-up', () => {
    // given
    seed([message(5)], 5, 2);

    // when
    applyDmEvent(client, created(message(9)), ctx());

    // then
    // 앞 메시지의 이벤트가 늦거나 빠질 수 있어 이벤트로는 빈틈없음을 알 수 없다.
    expect(cached()?.messages.map((m) => m.id)).toEqual([5, 9]);
    expect(cached()?.syncedId).toBe(5);
    expect(cached()?.syncedEpoch).toBe(2);
  });
});

describe('dm.message.updated', () => {
  it('replaces a cached message and refreshes the list', () => {
    // given
    seed([message(5), message(6)], 6, 1);

    // when
    applyDmEvent(client, updated(message(5, { status: 'HIDDEN', body: null })), ctx());

    // then
    expect(cached()?.messages.map((m) => m.status)).toEqual(['HIDDEN', 'VISIBLE']);
    expect(invalidated).toEqual([dmKeys.rooms]);
  });

  it('does not insert a message that is not in the cache', () => {
    // given
    seed([message(5), message(6)], 6, 1);

    // when
    applyDmEvent(client, updated(message(2, { status: 'DELETED', body: null })), ctx());

    // then
    expect(cached()?.messages.map((m) => m.id)).toEqual([5, 6]);
  });
});

describe('dm.room.read', () => {
  it('raises only that member’s lastReadMessageId without refetching', () => {
    // given
    client.setQueryData(dmKeys.room(ROOM_ID), room());

    // when
    applyDmEvent(client, read(2, 8), ctx());

    // then
    const data = client.getQueryData<DmRoomResponse>(dmKeys.room(ROOM_ID));
    expect(data?.members.map((m) => m.lastReadMessageId)).toEqual([3, 8, 3]);
    expect(data?.myLastReadMessageId).toBe(3);
    expect(invalidated).toEqual([]);
  });

  it('does not lower a member’s lastReadMessageId', () => {
    // given
    client.setQueryData(dmKeys.room(ROOM_ID), room());

    // when
    applyDmEvent(client, read(2, 1), ctx());

    // then
    const data = client.getQueryData<DmRoomResponse>(dmKeys.room(ROOM_ID));
    expect(data?.members[1].lastReadMessageId).toBe(3);
  });

  it('raises my last read and refreshes the list and badge when I read', () => {
    // given
    client.setQueryData(dmKeys.room(ROOM_ID), room());

    // when
    applyDmEvent(client, read(MY_ID, 8), ctx());

    // then
    const data = client.getQueryData<DmRoomResponse>(dmKeys.room(ROOM_ID));
    expect(data?.myLastReadMessageId).toBe(8);
    expect(invalidated).toEqual([dmKeys.rooms, dmKeys.unreadCount]);
  });
});

describe('dm.room.updated', () => {
  it('refreshes the room, the list and the badge', () => {
    // when
    applyDmEvent(client, { type: 'dm.room.updated', data: { roomId: ROOM_ID } }, ctx());

    // then
    expect(invalidated).toEqual([dmKeys.room(ROOM_ID), dmKeys.rooms, dmKeys.unreadCount]);
  });
});

describe('dm.image.failed', () => {
  const failed = (roomId: number, clientMessageId: string): DmEvent => ({
    type: 'dm.image.failed',
    data: { roomId, mediaId: 11, clientMessageId },
  });
  const processing = (id: number, clientMessageId: string): LocalMessage =>
    message(id, {
      type: 'IMAGE',
      sender: { id: MY_ID, nickname: '별이', avatarUrl: null },
      clientMessageId,
      local: 'processing',
      localImage: {
        uri: 'file:///a.jpg',
        width: 10,
        height: 10,
        progress: 1,
        mediaId: 11,
        assetUri: 'file:///a.heic',
      },
    });

  it('marks only the local bubble with the same clientMessageId as failed', () => {
    // given
    seed([message(5), processing(-1, 'c1'), processing(-2, 'c2')], 5, 1);

    // when
    applyDmEvent(client, failed(ROOM_ID, 'c1'), ctx());

    // then
    expect(cached()?.messages.map((m) => m.local)).toEqual([undefined, 'failed', 'processing']);
    expect(invalidated).toEqual([]);
  });

  it('leaves a room without cached messages alone', () => {
    // when
    applyDmEvent(client, failed(ROOM_ID, 'c1'), ctx());

    // then
    expect(cached()).toBeUndefined();
    expect(invalidated).toEqual([]);
  });

  it('replaces a processing bubble with the created image message only once', () => {
    // given
    seed([message(5), processing(-1, 'c1')], 5, 1);
    const image = message(6, {
      type: 'IMAGE',
      sender: { id: MY_ID, nickname: '별이', avatarUrl: null },
      clientMessageId: 'c1',
    });

    // when
    applyDmEvent(client, created(image), ctx());
    applyDmEvent(client, created(image), ctx());

    // then
    expect(cached()?.messages.map((m) => m.id)).toEqual([5, 6]);
  });
});
