// 앱 apps/mobile/types/api/dm.ts 에서 신고 화면(DM_MESSAGE 대상)이 쓰는 타입만 같은 이름으로 복사했다.

/** 탈퇴한 사용자는 nickname·avatarUrl이 null이다. 문구는 화면이 붙인다. */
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

/** DM 사진 한 장. 주소는 비공개 버킷의 presigned GET이고 urlExpiresAt에 만료된다. */
export interface DmImageResponse {
  mediaId: number;
  width: number;
  height: number;
  largeUrl: string;
  smallUrl: string;
  urlExpiresAt: string;
}

export type DmRoomType = 'DIRECT' | 'GROUP';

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
