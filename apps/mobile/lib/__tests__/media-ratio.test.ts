import { ratioChoices, resolveRatio } from '@/lib/media-ratio';

describe('resolveRatio', () => {
  it('clamps a tall first photo to 0.8', () => {
    // given
    const first = { width: 300, height: 1000 };
    // when
    const ratio = resolveRatio('original', first);
    // then
    expect(ratio).toBe(0.8);
  });

  it('clamps a wide panorama to 1.91', () => {
    expect(resolveRatio('original', { width: 4000, height: 1000 })).toBe(1.91);
  });

  it('uses the first item ratio inside the range', () => {
    expect(resolveRatio('original', { width: 4000, height: 3000 })).toBe(4000 / 3000);
  });

  it('falls back to square without a first item', () => {
    expect(resolveRatio('original', undefined)).toBe(1);
    expect(resolveRatio('original', { width: 0, height: 10 })).toBe(1);
  });

  it('returns fixed values for 1:1 and 4:5', () => {
    expect(resolveRatio('1:1', undefined)).toBe(1);
    expect(resolveRatio('4:5', { width: 4000, height: 1000 })).toBe(0.8);
  });
});

describe('ratioChoices', () => {
  it('offers only original when the first item is a video', () => {
    expect(ratioChoices(true)).toEqual(['original']);
  });

  it('offers all choices for a photo', () => {
    expect(ratioChoices(false)).toEqual(['original', '1:1', '4:5']);
  });
});
