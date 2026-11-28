import { chooseActiveMedia } from '@/lib/video-autoplay';
import type { PostMediaResponse } from '@/types/api/post';

function media(id: number, type: 'IMAGE' | 'VIDEO', url: string | null = `https://r2/${id}`): PostMediaResponse {
  return { id, type, url, thumbnailUrl: null, posterUrl: null, width: 1, height: 1, durationMs: null };
}

const posts: Record<number, PostMediaResponse[]> = {
  1: [media(10, 'IMAGE'), media(11, 'VIDEO')],
  2: [media(20, 'VIDEO')],
  3: [media(30, 'VIDEO', null)],
};
const mediaOf = (id: number) => posts[id] ?? [];

describe('chooseActiveMedia', () => {
  it('returns null for an empty list', () => {
    expect(chooseActiveMedia([], () => 0, mediaOf)).toBeNull();
  });

  it('excludes cards visible less than 60 percent', () => {
    expect(chooseActiveMedia([{ postId: 2, percent: 59 }], () => 0, mediaOf)).toBeNull();
  });

  it('includes a card visible exactly 60 percent', () => {
    expect(chooseActiveMedia([{ postId: 2, percent: 60 }], () => 0, mediaOf)).toEqual({
      postId: 2,
      mediaId: 20,
      url: 'https://r2/20',
    });
  });

  it('picks the top card when two cards pass 60 percent', () => {
    const visible = [
      { postId: 2, percent: 70 },
      { postId: 1, percent: 90 },
    ];
    expect(chooseActiveMedia(visible, () => 0, mediaOf)?.postId).toBe(2);
  });

  it('skips a top card below the threshold and picks the next', () => {
    const visible = [
      { postId: 1, percent: 30 },
      { postId: 2, percent: 100 },
    ];
    expect(chooseActiveMedia(visible, () => 0, mediaOf)?.postId).toBe(2);
  });

  it('returns null when the current page is a photo', () => {
    expect(chooseActiveMedia([{ postId: 1, percent: 100 }], () => 0, mediaOf)).toBeNull();
  });

  it('follows the current page of the card', () => {
    expect(chooseActiveMedia([{ postId: 1, percent: 100 }], () => 1, mediaOf)?.mediaId).toBe(11);
  });

  it('returns null when the video has no url yet', () => {
    expect(chooseActiveMedia([{ postId: 3, percent: 100 }], () => 0, mediaOf)).toBeNull();
  });

  it('returns null when the page is out of range', () => {
    expect(chooseActiveMedia([{ postId: 2, percent: 100 }], () => 5, mediaOf)).toBeNull();
  });
});
