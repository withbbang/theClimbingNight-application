import type { DmMessageResponse } from '@/types/api/dm';

/** 서버가 WebSocket으로 보내는 DM 이벤트. `{"type":"ping"}`은 연결 관리자가 걸러서 여기에 없다. */
export type DmEvent =
  | {
      type: 'dm.message.created' | 'dm.message.updated';
      data: { roomId: number; message: DmMessageResponse };
    }
  | { type: 'dm.room.read'; data: { roomId: number; userId: number; lastReadMessageId: number } }
  | { type: 'dm.room.updated'; data: { roomId: number } }
  /** 내가 올린 사진이 게시되지 못했다. 올린 사람의 연결에만 온다. */
  | { type: 'dm.image.failed'; data: { roomId: number; mediaId: number; clientMessageId: string } };
