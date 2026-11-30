import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import type { RoomMessages } from '@/hooks/use-room-messages';
import { mergeMessages } from '@/lib/dm-messages';
import type { DmRoomResponse } from '@/types/api/dm';
import type { DmEvent } from '@/types/api/dm-events';

export interface DmEventContext {
  myId: number;
  /** 이 이벤트를 받은 연결의 epoch. */
  epoch: number;
  /** 다시 받을 쿼리 키. 부르는 쪽이 묶어서 한 번씩 무효화한다. */
  invalidate: (key: QueryKey) => void;
}

/**
 * WebSocket 이벤트 하나를 캐시에 반영한다. 메시지 캐시는 이미 받아 둔 방만 고치고(안 연 방은 들어갈 때 받는다),
 * 목록·배지·방 정보는 다시 받도록 키만 넘긴다.
 */
export function applyDmEvent(client: QueryClient, event: DmEvent, ctx: DmEventContext): void {
  switch (event.type) {
    case 'dm.message.created': {
      const { roomId, message } = event.data;
      client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
        prev
          ? {
              ...prev,
              messages: mergeMessages(prev.messages, [message]),
              // 같은 연결 안에서 맞춘 뒤 이어 온 이벤트만 빈틈이 없다고 본다.
              syncedId:
                prev.syncedEpoch === ctx.epoch
                  ? Math.max(prev.syncedId, message.id)
                  : prev.syncedId,
            }
          : prev,
      );
      ctx.invalidate(dmKeys.rooms);
      ctx.invalidate(dmKeys.unreadCount);
      return;
    }
    case 'dm.message.updated': {
      const { roomId, message } = event.data;
      client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
        // 받아 두지 않은 옛 메시지를 끼워 넣으면 사이가 빈다.
        prev?.messages.some((m) => m.id === message.id)
          ? { ...prev, messages: mergeMessages(prev.messages, [message]) }
          : prev,
      );
      ctx.invalidate(dmKeys.rooms);
      return;
    }
    case 'dm.room.read': {
      const { roomId, userId, lastReadMessageId } = event.data;
      const mine = userId === ctx.myId;
      client.setQueryData<DmRoomResponse>(dmKeys.room(roomId), (prev) =>
        prev
          ? {
              ...prev,
              myLastReadMessageId: mine
                ? Math.max(prev.myLastReadMessageId, lastReadMessageId)
                : prev.myLastReadMessageId,
              members: prev.members.map((member) =>
                member.id === userId && member.lastReadMessageId < lastReadMessageId
                  ? { ...member, lastReadMessageId }
                  : member,
              ),
            }
          : prev,
      );
      // 남이 읽은 건 안 읽은 사람 수만 바뀌니 다시 받지 않는다.
      if (mine) {
        ctx.invalidate(dmKeys.rooms);
        ctx.invalidate(dmKeys.unreadCount);
      }
      return;
    }
    case 'dm.room.updated': {
      ctx.invalidate(dmKeys.room(event.data.roomId));
      ctx.invalidate(dmKeys.rooms);
      ctx.invalidate(dmKeys.unreadCount);
      return;
    }
  }
}
