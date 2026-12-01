import {
  badgeText,
  mergeMessages,
  previewText,
  roomTitle,
  senderName,
  statusText,
  systemText,
  unreadReaders,
  withDaySeparators,
  type LocalMessage,
} from '@/lib/dm-messages';
import type { DmMemberResponse, DmMessageResponse, DmSenderResponse } from '@/types/api/dm';

const sender = (id: number, nickname: string | null = `u${id}`): DmSenderResponse => ({
  id,
  nickname,
  avatarUrl: null,
});

const msg = (id: number, over: Partial<LocalMessage> = {}): LocalMessage => ({
  id,
  roomId: 1,
  type: 'TEXT',
  sender: sender(1),
  body: `m${id}`,
  system: null,
  status: 'VISIBLE',
  clientMessageId: null,
  createdAt: '2026-11-30T01:00:00Z',
  image: null,
  ...over,
});

const member = (id: number, lastReadMessageId: number, active = true): DmMemberResponse => ({
  id,
  nickname: `u${id}`,
  avatarUrl: null,
  lastReadMessageId,
  active,
});

describe('mergeMessages', () => {
  it('keeps one message when the response arrives before the poll', () => {
    const sending = msg(-1, { clientMessageId: 'c1', local: 'sending' });
    const merged = mergeMessages([sending], [msg(10, { clientMessageId: 'c1' })]);
    expect(merged.map((m) => m.id)).toEqual([10]);
    expect(merged[0].local).toBeUndefined();
  });

  it('keeps one message when the poll arrives before the response', () => {
    const afterPoll = mergeMessages([], [msg(10, { clientMessageId: 'c1' })]);
    const afterResponse = mergeMessages(afterPoll, [msg(10, { clientMessageId: 'c1' })]);
    expect(afterResponse.map((m) => m.id)).toEqual([10]);
  });

  it('replaces an already received message with the deleted version', () => {
    const merged = mergeMessages([msg(5)], [msg(5, { status: 'DELETED', body: null })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].status).toBe('DELETED');
  });

  it('does not bring a deleted message back with a late visible snapshot', () => {
    // given
    const deleted = mergeMessages([msg(5)], [msg(5, { status: 'DELETED', body: null })]);

    // when
    const merged = mergeMessages(deleted, [msg(5)]);

    // then
    expect(merged).toHaveLength(1);
    expect(merged[0].status).toBe('DELETED');
    expect(merged[0].body).toBeNull();
  });

  it('sorts ascending and keeps local messages last in creation order', () => {
    const merged = mergeMessages(
      [msg(-2, { local: 'sending' }), msg(8), msg(-1, { local: 'failed' })],
      [msg(9), msg(3)],
    );
    expect(merged.map((m) => m.id)).toEqual([3, 8, 9, -2, -1]);
  });

  it('keeps unrelated local messages', () => {
    const merged = mergeMessages(
      [msg(-1, { clientMessageId: 'a', local: 'failed' })],
      [msg(4, { clientMessageId: 'b' })],
    );
    expect(merged.map((m) => m.id)).toEqual([4, -1]);
  });
});

describe('unreadReaders', () => {
  it('counts active non-senders who have not read it', () => {
    const members = [
      member(1, 0), // sender
      member(2, 4), // not read
      member(3, 5), // read
      member(4, 0, false), // inactive
      member(5, 9), // read
    ];
    expect(unreadReaders(msg(5), members)).toBe(1);
  });

  it('is zero when everyone read', () => {
    expect(unreadReaders(msg(5), [member(1, 0), member(2, 5)])).toBe(0);
  });
});

describe('roomTitle', () => {
  const others = ['가', '나', '다', '라'].map((nickname, i) => ({ id: i + 2, nickname }));
  const me = { id: 1, nickname: '나me' };

  it('uses the title when present', () => {
    expect(roomTitle({ type: 'GROUP', title: '번개', members: [me, ...others] }, 1)).toBe('번개');
  });

  it('uses the partner nickname in a direct room', () => {
    expect(roomTitle({ type: 'DIRECT', title: null, members: [me, others[0]] }, 1)).toBe('가');
  });

  it('shows a withdrawn partner in a direct room', () => {
    const room = { type: 'DIRECT' as const, title: null, members: [me, { id: 2, nickname: null }] };
    expect(roomTitle(room, 1)).toBe('탈퇴한 사용자');
  });

  it('ignores memberCount in a direct room', () => {
    const room = { type: 'DIRECT' as const, title: null, members: [others[0]], memberCount: 9 };
    expect(roomTitle(room, 1)).toBe('가');
  });

  it('lists three names and counts the rest in a group', () => {
    expect(roomTitle({ type: 'GROUP', title: null, members: [me, ...others] }, 1)).toBe(
      '가, 나, 다 외 1명',
    );
  });

  it('lists everyone when three or fewer', () => {
    expect(roomTitle({ type: 'GROUP', title: null, members: [me, ...others.slice(0, 2)] }, 1)).toBe(
      '가, 나',
    );
  });

  it('uses memberCount for the total of a summary preview', () => {
    const room = { type: 'GROUP' as const, title: null, members: others, memberCount: 8 };
    expect(roomTitle(room, 1)).toBe('가, 나, 다 외 4명');
  });

  it('names withdrawn group members', () => {
    const room = { type: 'GROUP' as const, title: null, members: [{ id: 2, nickname: null }] };
    expect(roomTitle(room, 1)).toBe('탈퇴한 사용자');
  });
});

describe('texts', () => {
  const actor = sender(1, '홍');

  it('writes the four system messages', () => {
    const base = { actor, targets: [], title: null };
    expect(systemText({ ...base, kind: 'CREATED' })).toBe('홍님이 대화방을 만들었어요');
    expect(
      systemText({ ...base, kind: 'INVITED', targets: [sender(2, '가'), sender(3, '나')] }),
    ).toBe('홍님이 가, 나님을 초대했어요');
    expect(systemText({ ...base, kind: 'LEFT' })).toBe('홍님이 나갔어요');
    expect(systemText({ ...base, kind: 'RENAMED', title: '번개' })).toBe(
      "홍님이 방 이름을 '번개'(으)로 바꿨어요",
    );
    expect(systemText({ ...base, kind: 'RENAMED' })).toBe('홍님이 방 이름을 지웠어요');
  });

  it('names a withdrawn actor', () => {
    expect(systemText({ kind: 'LEFT', actor: sender(1, null), targets: [], title: null })).toBe(
      '탈퇴한 사용자님이 나갔어요',
    );
    expect(systemText({ kind: 'LEFT', actor: null, targets: [], title: null })).toBe(
      '탈퇴한 사용자님이 나갔어요',
    );
  });

  it('names senders and statuses', () => {
    expect(senderName(sender(1, '홍'))).toBe('홍');
    expect(senderName(sender(1, null))).toBe('탈퇴한 사용자');
    expect(senderName(null)).toBe('탈퇴한 사용자');
    expect(statusText('VISIBLE')).toBeNull();
    expect(statusText('DELETED')).toBe('삭제된 메시지예요');
    expect(statusText('HIDDEN_PENDING')).toBe('운영진 확인 중인 메시지예요');
    expect(statusText('HIDDEN')).toBe('운영진이 가린 메시지예요');
  });
});

describe('withDaySeparators', () => {
  it('adds a day line where the Seoul date changes (UTC 15:00 boundary)', () => {
    const rows = withDaySeparators([
      msg(1, { createdAt: '2026-11-29T14:59:59Z' }),
      msg(2, { createdAt: '2026-11-29T15:00:00Z' }),
      msg(3, { createdAt: '2026-11-29T16:00:00Z' }),
      msg(-1, { createdAt: '2026-11-30T16:00:00Z', clientMessageId: 'abc', local: 'sending' }),
    ]);
    expect(rows.map((r) => r.key)).toEqual([
      'day-2026-11-29',
      'm-1',
      'day-2026-11-30',
      'm-2',
      'm-3',
      'day-2026-12-01',
      'c-abc',
    ]);
    expect(rows[0]).toMatchObject({ kind: 'day', label: expect.stringContaining('11월 29일') });
  });

  it('returns nothing for no messages', () => {
    expect(withDaySeparators([])).toEqual([]);
  });
});

describe('badgeText', () => {
  it('hides zero and caps at 99+', () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(5)).toBe('5');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });
});

describe('roomTitle fallback', () => {
  it('falls back when only I am left in a group', () => {
    const room = { type: 'GROUP' as const, title: null, members: [], memberCount: 1 };
    expect(roomTitle(room, 1)).toBe('대화방');
  });
});

describe('previewText', () => {
  const text = (over: Partial<DmMessageResponse>): DmMessageResponse => ({
    id: 1,
    roomId: 1,
    type: 'TEXT',
    sender: { id: 2, nickname: '벽돌', avatarUrl: null },
    body: '그럼 7시에',
    system: null,
    status: 'VISIBLE',
    clientMessageId: null,
    createdAt: '2026-11-24T03:00:00Z',
    image: null,
    ...over,
  });

  it('shows the body, with a sender prefix in groups only', () => {
    expect(previewText(text({}), 'DIRECT')).toBe('그럼 7시에');
    expect(previewText(text({}), 'GROUP')).toBe('벽돌: 그럼 7시에');
  });

  it('shows the status text instead of the body', () => {
    expect(previewText(text({ status: 'DELETED', body: null }), 'DIRECT')).toBe(
      '삭제된 메시지예요',
    );
  });

  it('shows system text without a prefix', () => {
    const system = text({
      type: 'SYSTEM',
      sender: null,
      body: null,
      system: {
        kind: 'LEFT',
        actor: { id: 3, nickname: '홀드요정', avatarUrl: null },
        targets: [],
        title: null,
      },
    });
    expect(previewText(system, 'GROUP')).toBe('홀드요정님이 나갔어요');
  });

  it('shows a sent-photo text for an image message', () => {
    const image = text({ type: 'IMAGE', body: null, sender: { id: 2, nickname: '별이', avatarUrl: null } });
    expect(previewText(image, 'DIRECT')).toBe('사진을 보냈어요');
    expect(previewText(image, 'GROUP')).toBe('별이: 사진을 보냈어요');
  });

  it('is empty without a last message and names a withdrawn sender', () => {
    expect(previewText(null, 'GROUP')).toBe('');
    expect(previewText(text({ sender: null }), 'GROUP')).toBe('탈퇴한 사용자: 그럼 7시에');
  });
});
