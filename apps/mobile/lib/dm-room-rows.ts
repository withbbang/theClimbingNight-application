import { formatClock } from '@/lib/kst';
import { systemText, unreadReaders, withDaySeparators, type LocalMessage } from '@/lib/dm-messages';
import type { DmMemberResponse } from '@/types/api/dm';

/** 방 화면 목록의 한 줄. 말풍선 줄은 앞뒤 말풍선과 붙는지, 시각을 보일지까지 정해 둔다. */
export type RoomRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'system'; key: string; text: string }
  | {
      kind: 'message';
      key: string;
      message: LocalMessage;
      mine: boolean;
      /** 같은 사람의 바로 앞 말풍선과 이어진다. */
      joinPrev: boolean;
      /** 같은 사람의 바로 뒤 말풍선과 이어진다. */
      joinNext: boolean;
      /** 같은 사람이 같은 분에 이어 보낸 말풍선은 마지막에만 시각을 붙인다. */
      showTime: boolean;
      /** 내 서버 메시지의 안 읽은 사람 수. 그 밖에는 0. */
      unread: number;
    };

/**
 * 보내는 중 말풍선과 서버가 받아 준 메시지가 같은 줄로 이어지게 clientMessageId로 묶는다.
 * 줄이 그대로 남아야 "홀드가 켜지는" 전환이 그 자리에서 일어난다.
 */
export function messageKey(message: LocalMessage): string {
  return message.clientMessageId && message.sender
    ? `c-${message.sender.id}-${message.clientMessageId}`
    : `m-${message.id}`;
}

export function roomRows(
  messages: LocalMessage[],
  members: DmMemberResponse[],
  myId: number,
): RoomRow[] {
  const base = withDaySeparators(messages);
  const bubble = (index: number) => {
    const row = base[index];
    return row?.kind === 'message' && row.message.type !== 'SYSTEM' ? row.message : null;
  };
  const sameSender = (a: LocalMessage | null, b: LocalMessage | null) =>
    !!a?.sender && !!b?.sender && a.sender.id === b.sender.id;

  return base.map((row, index): RoomRow => {
    if (row.kind === 'day') {
      return row;
    }
    const message = row.message;
    if (message.type === 'SYSTEM') {
      return {
        kind: 'system',
        key: row.key,
        text: message.system ? systemText(message.system) : '',
      };
    }
    const prev = bubble(index - 1);
    const next = bubble(index + 1);
    const joinNext = sameSender(message, next);
    const mine = message.sender?.id === myId;
    return {
      kind: 'message',
      key: messageKey(message),
      message,
      mine,
      joinPrev: sameSender(message, prev),
      joinNext,
      showTime:
        !joinNext || !next || formatClock(next.createdAt) !== formatClock(message.createdAt),
      // 시스템·로컬 메시지에는 읽음 수가 없다.
      unread: mine && message.id > 0 ? unreadReaders(message, members) : 0,
    };
  });
}
