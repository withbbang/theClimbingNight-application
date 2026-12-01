import { apiFetch } from '@/lib/api';
import type { CursorResponse } from '@/types/api/common';
import type {
  DmImageStatusResponse,
  DmImageUploadResponse,
  DmMessageResponse,
  DmRoomResponse,
  DmRoomSummaryResponse,
  DmSocketTicketResponse,
  DmUnreadCountResponse,
  UserSearchResponse,
} from '@/types/api/dm';

export const DM_ROOMS_PAGE_SIZE = 20;
export const DM_MESSAGES_PAGE_SIZE = 20;
export const USER_SEARCH_SIZE = 20;

const cursorParam = (cursor?: string | null) =>
  cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';

export const dmApi = {
  /** WebSocket 연결용 일회용 티켓(30초). */
  wsTicket() {
    return apiFetch<DmSocketTicketResponse>('/dm/ws-tickets', { method: 'POST' });
  },
  rooms(cursor?: string | null) {
    return apiFetch<CursorResponse<DmRoomSummaryResponse>>(
      `/dm/rooms?size=${DM_ROOMS_PAGE_SIZE}${cursorParam(cursor)}`,
    );
  },
  room(id: number) {
    return apiFetch<DmRoomResponse>(`/dm/rooms/${id}`);
  },
  /** 이미 있으면 200, 새로 만들면 201. 둘 다 같은 응답이다. */
  openDirect(userId: number) {
    return apiFetch<DmRoomResponse>('/dm/rooms/direct', { method: 'POST', body: { userId } });
  },
  createGroup(request: { title: string | null; memberIds: number[] }) {
    return apiFetch<DmRoomResponse>('/dm/rooms', { method: 'POST', body: request });
  },
  rename(id: number, title: string | null) {
    return apiFetch<DmRoomResponse>(`/dm/rooms/${id}`, { method: 'PATCH', body: { title } });
  },
  invite(id: number, userIds: number[]) {
    return apiFetch<DmRoomResponse>(`/dm/rooms/${id}/members`, {
      method: 'POST',
      body: { userIds },
    });
  },
  leave(id: number) {
    return apiFetch<void>(`/dm/rooms/${id}/members/me`, { method: 'DELETE' });
  },
  setMuted(id: number, muted: boolean) {
    return apiFetch<void>(`/dm/rooms/${id}/settings`, { method: 'PUT', body: { muted } });
  },
  read(id: number, lastReadMessageId: number) {
    return apiFetch<void>(`/dm/rooms/${id}/read`, { method: 'PUT', body: { lastReadMessageId } });
  },
  /** 이전 메시지. 최신에서 과거 순이고 nextCursor가 더 오래된 쪽이다. */
  messages(id: number, cursor?: string | null) {
    return apiFetch<CursorResponse<DmMessageResponse>>(
      `/dm/rooms/${id}/messages?size=${DM_MESSAGES_PAGE_SIZE}${cursorParam(cursor)}`,
    );
  },
  /** 빈 구간 채우기. 과거에서 최신 순이고 더 있으면 nextCursor가 있다. */
  messagesAfter(id: number, after: number) {
    return apiFetch<CursorResponse<DmMessageResponse>>(`/dm/rooms/${id}/messages?after=${after}`);
  },
  send(id: number, request: { clientMessageId: string; body: string }) {
    return apiFetch<DmMessageResponse>(`/dm/rooms/${id}/messages`, {
      method: 'POST',
      body: request,
    });
  },
  /** 사진 한 장 올리기를 시작한다. 같은 clientMessageId로 다시 부르면 있는 것을 돌려준다. */
  startImage(id: number, request: { clientMessageId: string; contentType: 'image/jpeg'; byteSize: number }) {
    return apiFetch<DmImageUploadResponse>(`/dm/rooms/${id}/images`, { method: 'POST', body: request });
  },
  /** R2 PUT이 끝났음을 알린다. 이미 넘어간 사진이면 지금 상태를 돌려준다. */
  completeImage(mediaId: number) {
    return apiFetch<DmImageStatusResponse>(`/dm/images/${mediaId}/complete`, { method: 'POST' });
  },
  /** 사진 상태와 새 주소. */
  image(mediaId: number) {
    return apiFetch<DmImageStatusResponse>(`/dm/images/${mediaId}`);
  },
  remove(messageId: number) {
    return apiFetch<void>(`/dm/messages/${messageId}`, { method: 'DELETE' });
  },
  unreadCount() {
    return apiFetch<DmUnreadCountResponse>('/dm/unread-count');
  },
  searchUsers(nickname: string) {
    return apiFetch<UserSearchResponse[]>(
      `/users?nickname=${encodeURIComponent(nickname)}&size=${USER_SEARCH_SIZE}`,
    );
  },
};
