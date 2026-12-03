export interface NoticeSummaryResponse {
  id: number;
  title: string;
  pinned: boolean;
  publishedAt: string;
}

export interface NoticeResponse extends NoticeSummaryResponse {
  body: string;
  updatedAt: string;
}

/** 작성·수정 요청. 작성할 때만 회원에게 알림이 간다. */
export interface NoticeRequest {
  title: string;
  body: string;
  pinned: boolean;
}
