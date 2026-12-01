import { formatDay, toDateKey } from '@/lib/kst';
import type {
  DmMemberResponse,
  DmMessageResponse,
  DmMessageStatus,
  DmRoomType,
  DmSenderResponse,
  DmSystemResponse,
} from '@/types/api/dm';

const WITHDRAWN = '탈퇴한 사용자';

/** 보낼 수 있는 본문 길이(코드 포인트). 서버와 같은 한도다. */
export const DM_BODY_MAX = 1000;

/** 이모지처럼 두 칸을 쓰는 글자도 한 글자로 센다. */
export function bodyLength(text: string): number {
  return [...text].length;
}

/** 앞뒤 공백을 뺀 본문이 비지 않고 한도 안인지. */
export function canSendBody(text: string): boolean {
  const length = bodyLength(text.trim());
  return length >= 1 && length <= DM_BODY_MAX;
}

/** 아직 게시되지 않은 내 사진. */
export interface LocalImage {
  /** 미리보기로 보여 줄 파일(고른 사진). */
  uri: string;
  width: number;
  height: number;
  /** 업로드 진행률 0~1. */
  progress: number;
  /** 시작한 뒤 서버가 준 id. 처리 중 상태를 다시 물을 때 쓴다. */
  mediaId?: number;
  /** 준비한 JPEG. 다시 보내면 준비를 건너뛴다. complete가 성공하면 지운다. */
  preparedUri?: string;
  /** 고른 원본. 준비한 파일이 없으면 여기서 다시 준비한다. */
  assetUri: string;
  /**
   * `uri` 파일의 픽셀 크기. `width`·`height`는 준비가 끝나면 올릴 JPEG 크기로 바뀌지만 미리보기는 계속 고른
   * 사진이라, iOS 흐림 반지름을 맞출 때는 이 값을 쓴다. 없으면 `width`·`height`를 쓴다.
   */
  previewWidth?: number;
  previewHeight?: number;
  /** 실패 문구. */
  errorText?: string;
}

/**
 * 보내는 중·실패 말풍선은 id를 음수 임시값으로 둔다.
 * 글은 'sending' | 'failed', 사진은 'uploading' | 'processing' | 'failed'이고 사진이면 localImage가 있다.
 */
export type LocalMessage = DmMessageResponse & {
  local?: 'sending' | 'failed' | 'uploading' | 'processing';
  localImage?: LocalImage;
};

// 로컬 말풍선의 임시 id. 서버 id와 겹치지 않게 음수로 내려간다. 글·사진이 같이 쓴다.
let nextLocalId = -1;

export function nextLocalMessageId(): number {
  const id = nextLocalId;
  nextLocalId -= 1;
  return id;
}

export type MessageRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'message'; key: string; message: LocalMessage };

/**
 * 같은 id는 들어온 값으로 바꾸고, 같은 clientMessageId의 로컬 메시지는 지운다. 로컬은 맨 뒤.
 * 지운 메시지는 되돌릴 수 없으니, 이미 DELETED인 메시지는 늦게 온 다른 상태로 바꾸지 않는다.
 */
export function mergeMessages(
  current: LocalMessage[],
  incoming: DmMessageResponse[],
): LocalMessage[] {
  const byId = new Map<number, LocalMessage>();
  const locals: LocalMessage[] = [];
  for (const message of current) {
    if (message.id < 0) {
      locals.push(message);
    } else {
      byId.set(message.id, message);
    }
  }
  for (const message of incoming) {
    if (byId.get(message.id)?.status === 'DELETED' && message.status !== 'DELETED') {
      continue;
    }
    byId.set(message.id, message);
  }
  const confirmed = new Set<string>();
  for (const message of byId.values()) {
    if (message.clientMessageId) {
      confirmed.add(message.clientMessageId);
    }
  }
  const pending = locals.filter(
    (message) => !message.clientMessageId || !confirmed.has(message.clientMessageId),
  );
  return [...[...byId.values()].sort((a, b) => a.id - b.id), ...pending];
}

/** 안 읽은 사람 수: 활성이고, 보낸 사람이 아니고, 아직 이 메시지까지 읽지 않은 멤버. */
export function unreadReaders(message: DmMessageResponse, members: DmMemberResponse[]): number {
  return members.filter(
    (member) =>
      member.active && member.id !== message.sender?.id && member.lastReadMessageId < message.id,
  ).length;
}

interface TitleRoom {
  type: DmRoomType;
  title: string | null;
  members: { id: number; nickname: string | null }[];
  memberCount?: number;
}

export function roomTitle(room: TitleRoom, myId: number): string {
  if (room.title) {
    return room.title;
  }
  const others = room.members.filter((member) => member.id !== myId);
  if (room.type === 'DIRECT') {
    return others[0]?.nickname ?? WITHDRAWN;
  }
  const names = others.slice(0, 3).map((member) => member.nickname ?? WITHDRAWN);
  const total = room.memberCount != null ? room.memberCount - 1 : others.length;
  const title = total > 3 ? `${names.join(', ')} 외 ${total - 3}명` : names.join(', ');
  // 단체방에 나만 남았으면 부를 이름이 없다.
  return title || '대화방';
}

/** 대화 목록 줄의 마지막 메시지 미리보기. 단체방은 보낸 사람 닉네임을 앞에 붙인다. */
export function previewText(message: DmMessageResponse | null, type: DmRoomType): string {
  if (!message) {
    return '';
  }
  if (message.type === 'SYSTEM' && message.system) {
    return systemText(message.system);
  }
  const content =
    statusText(message.status) ?? message.body ?? (message.type === 'IMAGE' ? '사진을 보냈어요' : '');
  return type === 'GROUP' ? `${senderName(message.sender)}: ${content}` : content;
}

export function senderName(sender: DmSenderResponse | null): string {
  return sender?.nickname ?? WITHDRAWN;
}

export function systemText(system: DmSystemResponse): string {
  const actor = senderName(system.actor);
  switch (system.kind) {
    case 'CREATED':
      return `${actor}님이 대화방을 만들었어요`;
    case 'INVITED':
      return `${actor}님이 ${system.targets.map(senderName).join(', ')}님을 초대했어요`;
    case 'LEFT':
      return `${actor}님이 나갔어요`;
    case 'RENAMED':
      return system.title
        ? `${actor}님이 방 이름을 '${system.title}'(으)로 바꿨어요`
        : `${actor}님이 방 이름을 지웠어요`;
  }
}

export function statusText(status: DmMessageStatus): string | null {
  switch (status) {
    case 'DELETED':
      return '삭제된 메시지예요';
    case 'HIDDEN_PENDING':
      return '운영진 확인 중인 메시지예요';
    case 'HIDDEN':
      return '운영진이 가린 메시지예요';
    default:
      return null;
  }
}

/** 서울 날짜가 바뀌는 곳마다 날짜 줄을 끼운다. */
export function withDaySeparators(messages: LocalMessage[]): MessageRow[] {
  const rows: MessageRow[] = [];
  let lastDay: string | null = null;
  for (const message of messages) {
    const day = toDateKey(message.createdAt);
    if (day !== lastDay) {
      rows.push({ kind: 'day', key: `day-${day}`, label: formatDay(day) });
      lastDay = day;
    }
    const key =
      message.id < 0 && message.clientMessageId
        ? `c-${message.clientMessageId}`
        : `m-${message.id}`;
    rows.push({ kind: 'message', key, message });
  }
  return rows;
}

export function badgeText(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count >= 100 ? '99+' : String(count);
}
