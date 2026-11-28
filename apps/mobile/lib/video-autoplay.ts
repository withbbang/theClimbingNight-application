import type { PostMediaResponse } from '@/types/api/post';

/** 카드가 이 비율 이상 보여야 재생 후보가 된다. */
export const VISIBLE_THRESHOLD = 60;

export interface ActiveMedia {
  postId: number;
  mediaId: number;
  url: string;
}

/**
 * 보이는 카드 중 60% 이상 보이는 맨 위 카드를 고르고, 그 카드의 지금 장이
 * 영상이고 url이 있을 때만 돌려준다. 맨 위 카드가 사진이면 아래 카드는 보지 않는다.
 */
export function chooseActiveMedia(
  visible: { postId: number; percent: number }[],
  pageOf: (postId: number) => number,
  mediaOf: (postId: number) => PostMediaResponse[],
): ActiveMedia | null {
  const top = visible.find((item) => item.percent >= VISIBLE_THRESHOLD);
  if (!top) {
    return null;
  }
  const media = mediaOf(top.postId)[pageOf(top.postId)];
  if (!media || media.type !== 'VIDEO' || !media.url) {
    return null;
  }
  return { postId: top.postId, mediaId: media.id, url: media.url };
}
