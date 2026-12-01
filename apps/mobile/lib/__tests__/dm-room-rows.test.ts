import { messageKey, roomRows } from '@/lib/dm-room-rows';
import type { LocalMessage } from '@/lib/dm-messages';
import type { DmMemberResponse } from '@/types/api/dm';

const me = { id: 1, nickname: '별이', avatarUrl: null };
const king = { id: 2, nickname: '클라이밍왕', avatarUrl: null };

const message = (id: number, over: Partial<LocalMessage> = {}): LocalMessage => ({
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

const members: DmMemberResponse[] = [
  { ...me, lastReadMessageId: 9, active: true },
  { ...king, lastReadMessageId: 3, active: true },
  { id: 3, nickname: '벽돌', avatarUrl: null, lastReadMessageId: 9, active: false },
];

const bubbles = (rows: ReturnType<typeof roomRows>) =>
  rows.flatMap((row) => (row.kind === 'message' ? [row] : []));

it('joins consecutive bubbles of the same sender and shows the time once per minute', () => {
  // given
  const messages = [
    message(1),
    message(2, { createdAt: '2026-11-24T02:00:30Z' }),
    message(3, { createdAt: '2026-11-24T02:01:00Z' }),
    message(4, { sender: me }),
  ];

  // when
  const rows = bubbles(roomRows(messages, members, 1));

  // then
  expect(rows.map((r) => [r.joinPrev, r.joinNext, r.showTime])).toEqual([
    [false, true, false],
    [true, true, true],
    [true, false, true],
    [false, false, true],
  ]);
});

it('breaks the group at a system line and a day line', () => {
  // given
  const messages = [
    message(1),
    message(2, {
      type: 'SYSTEM',
      sender: null,
      body: null,
      system: { kind: 'LEFT', actor: king, targets: [], title: null },
    }),
    message(3),
    message(4, { createdAt: '2026-11-24T16:00:00Z' }),
  ];

  // when
  const rows = roomRows(messages, members, 1);

  // then
  expect(rows.map((r) => r.kind)).toEqual([
    'day',
    'message',
    'system',
    'message',
    'day',
    'message',
  ]);
  expect(bubbles(rows).map((r) => r.joinNext)).toEqual([false, false, false]);
});

it('does not join bubbles of withdrawn senders', () => {
  // given
  const messages = [message(1, { sender: null }), message(2, { sender: null })];

  // when
  const rows = bubbles(roomRows(messages, members, 1));

  // then
  expect(rows.map((r) => r.joinNext)).toEqual([false, false]);
});

it('counts unread readers only for my server messages', () => {
  // given
  const messages = [
    message(4),
    message(5, { sender: me }),
    message(-1, { sender: me, clientMessageId: 'c', local: 'sending' }),
  ];

  // when
  const rows = bubbles(roomRows(messages, members, 1));

  // then
  expect(rows.map((r) => r.unread)).toEqual([0, 1, 0]);
});

it('keeps the same key when a sending bubble is confirmed by the server', () => {
  // given
  const local = message(-1, { sender: me, clientMessageId: 'abc', local: 'sending' });
  const saved = message(7, { sender: me, clientMessageId: 'abc' });

  // then
  expect(messageKey(local)).toBe(messageKey(saved));
  expect(messageKey(message(8))).toBe('m-8');
});
