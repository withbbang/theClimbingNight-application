/** 탈퇴한 사용자는 nickname·avatarUrl이 null이다. 문구는 앱이 붙인다. */
export interface DmSenderResponse {
  id: number;
  nickname: string | null;
  avatarUrl: string | null;
}

export type DmSystemKind = 'CREATED' | 'INVITED' | 'LEFT' | 'RENAMED';

export interface DmSystemResponse {
  kind: DmSystemKind;
  actor: DmSenderResponse | null;
  targets: DmSenderResponse[];
  title: string | null;
}

export type DmMessageType = 'TEXT' | 'IMAGE' | 'SYSTEM';
export type DmMessageStatus = 'VISIBLE' | 'HIDDEN_PENDING' | 'HIDDEN' | 'DELETED';

/** DM 사진 한 장. 주소는 비공개 버킷의 presigned GET이고 urlExpiresAt에 만료된다. */
export interface DmImageResponse {
  mediaId: number;
  width: number;
  height: number;
  largeUrl: string;
  smallUrl: string;
  urlExpiresAt: string;
}

/** UPLOADING일 때만 url·headers·expiresAt이 있다. url 전체는 비밀값이라 로그에 남기지 않는다. */
export interface DmImageUploadResponse {
  mediaId: number;
  status: DmImageMediaStatus;
  url: string | null;
  headers: Record<string, string> | null;
  expiresAt: string | null;
}

export type DmImageMediaStatus = 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED' | 'REMOVED';

/** messageId는 게시된 뒤에 채워진다. image는 메시지가 보이고 사진이 READY일 때만 있다. */
export interface DmImageStatusResponse {
  mediaId: number;
  status: DmImageMediaStatus;
  messageId: number | null;
  image: DmImageResponse | null;
}

/**
 * 삭제·숨김이면 body는 null. SYSTEM이면 sender는 null이고 system이 있다.
 * image는 IMAGE·VISIBLE·지우지 않음·사진 READY일 때만 있다.
 */
export interface DmMessageResponse {
  id: number;
  roomId: number;
  type: DmMessageType;
  sender: DmSenderResponse | null;
  body: string | null;
  system: DmSystemResponse | null;
  status: DmMessageStatus;
  clientMessageId: string | null;
  createdAt: string;
  image: DmImageResponse | null;
}

/** active는 방에 남아 있는지. 1:1에서는 나간 상대도 이름을 붙이려고 담긴다. */
export interface DmMemberResponse {
  id: number;
  nickname: string | null;
  avatarUrl: string | null;
  lastReadMessageId: number;
  active: boolean;
}

export type DmRoomType = 'DIRECT' | 'GROUP';

export interface DmRoomResponse {
  id: number;
  type: DmRoomType;
  title: string | null;
  members: DmMemberResponse[];
  muted: boolean;
  myLastReadMessageId: number;
}

/** members는 나를 뺀 활성 멤버 최대 4명. */
export interface DmRoomSummaryResponse {
  id: number;
  type: DmRoomType;
  title: string | null;
  memberCount: number;
  members: DmSenderResponse[];
  lastMessage: DmMessageResponse | null;
  unreadCount: number;
  muted: boolean;
}

export interface DmUnreadCountResponse {
  count: number;
}

export interface UserSearchResponse {
  id: number;
  nickname: string;
  avatarUrl: string | null;
}

/** 운영진용. 지웠거나 숨겨도 body가 있고, 삭제 여부는 deleted로 따로 준다. */
export interface DmAdminMessageResponse {
  id: number;
  type: DmMessageType;
  sender: DmSenderResponse | null;
  body: string | null;
  system: DmSystemResponse | null;
  status: 'VISIBLE' | 'HIDDEN_PENDING' | 'HIDDEN';
  deleted: boolean;
  createdAt: string;
  /** 사진이 REMOVED가 아니면 있다(주소 5분). */
  image: DmImageResponse | null;
}

/** DM_MESSAGE 신고 대상의 운영진용 맥락. before·after는 오래된 순. */
export interface ReportDmMessageResponse {
  roomId: number;
  roomType: DmRoomType;
  message: DmAdminMessageResponse;
  before: DmAdminMessageResponse[];
  after: DmAdminMessageResponse[];
}

export interface DmSocketTicketResponse {
  ticket: string;
  expiresAt: string;
}
