/** status는 작성자 본인에게만 값이 있고 남에게는 null이다. */
export type PostStatus = 'DRAFT' | 'PENDING' | 'VISIBLE' | 'FAILED' | 'HIDDEN_PENDING' | 'HIDDEN';

export interface PostAuthorResponse {
  id: number;
  nickname: string;
  /** 96px. 사진이 없으면 null. */
  profileImageUrl: string | null;
}

/** 아직 정리 중이거나 글이 숨겨졌으면 url·thumbnailUrl은 null이다. */
export interface PostMediaResponse {
  id: number;
  type: 'IMAGE' | 'VIDEO';
  /** 사진은 표시본, 영상은 변환된 mp4. */
  url: string | null;
  thumbnailUrl: string | null;
  /** 영상 첫 화면 이미지. 사진이거나 아직 정리 중이면 null. */
  posterUrl: string | null;
  width: number;
  height: number;
  /** 영상만 값이 있다. */
  durationMs: number | null;
}

export interface PostResponse {
  id: number;
  author: PostAuthorResponse;
  body: string;
  media: PostMediaResponse[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  publishedAt: string | null;
  status: PostStatus | null;
  mine: boolean;
}

export type PostMediaSpec =
  | { contentType: 'image/jpeg'; byteSize: number; width: number; height: number }
  | {
      contentType: 'video/mp4';
      byteSize: number;
      width: number;
      height: number;
      durationMs: number;
    };

/** url 전체는 비밀값이다. 로그에 남기지 않는다. */
export interface PostUploadResponse {
  mediaId: number;
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface PostDraftResponse {
  postId: number;
  uploads: PostUploadResponse[];
}

export interface LikeResponse {
  likeCount: number;
  likedByMe: boolean;
}

export interface LikerResponse {
  userId: number;
  nickname: string;
  profileImageUrl: string | null;
}
