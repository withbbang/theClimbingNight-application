import { bubbleSize, pendingBlurRadius } from '@/components/dm/ImageBubble';

describe('pendingBlurRadius', () => {
  it('keeps the Android radius because Glide blurs the view-sized image', () => {
    // given
    const bubble = bubbleSize(4000, 3000);

    // when
    const radius = pendingBlurRadius('android', { width: 4000, height: 3000 }, bubble);

    // then
    expect(radius).toBe(14);
  });

  it('scales the iOS radius by how many source pixels fall on one bubble point', () => {
    // given 4000x3000 -> 240x180 말풍선, 1pt에 원본 16.67px
    const bubble = bubbleSize(4000, 3000);

    // when
    const radius = pendingBlurRadius('ios', { width: 4000, height: 3000 }, bubble);

    // then σ 9pt × 2 × 16.67
    expect(radius).toBe(300);
  });

  it('gives the same iOS radius when the source size is reported rotated', () => {
    // given HEIC 방향 태그 6: 픽셀은 4032x3024, 보이는 말풍선은 세로
    const bubble = bubbleSize(3024, 4032);

    // when
    const upright = pendingBlurRadius('ios', { width: 3024, height: 4032 }, bubble);
    const rotated = pendingBlurRadius('ios', { width: 4032, height: 3024 }, bubble);

    // then
    expect(rotated).toBe(upright);
  });

  it('does not go below the base iOS radius for a source smaller than the bubble', () => {
    // when
    const radius = pendingBlurRadius('ios', { width: 100, height: 100 }, bubbleSize(100, 100));

    // then
    expect(radius).toBe(18);
  });

  it('uses the base iOS radius when the source size is unknown', () => {
    // when
    const radius = pendingBlurRadius('ios', { width: 0, height: 0 }, bubbleSize(0, 0));

    // then
    expect(radius).toBe(18);
  });
});
