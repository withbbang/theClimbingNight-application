/** 세로 1:1.25부터 가로 1.91:1까지. 벗어나면 잘라서 보여 준다. */
export const MIN_RATIO = 0.8;
export const MAX_RATIO = 1.91;

export type RatioChoice = 'original' | '1:1' | '4:5';

/** 너비·높이가 0 이하면 정사각형(1)으로 본다. */
export function clampRatio(width: number, height: number): number {
  if (width <= 0 || height <= 0) {
    return 1;
  }
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height));
}

/** 피드 카드가 첫 장의 크기로 정하는 비율. */
export function mediaRatio(first: { width: number; height: number } | undefined): number {
  return first ? clampRatio(first.width, first.height) : 1;
}

export function resolveRatio(
  choice: RatioChoice,
  first: { width: number; height: number } | undefined,
): number {
  if (choice === '1:1') {
    return 1;
  }
  if (choice === '4:5') {
    return 0.8;
  }
  return mediaRatio(first);
}

/** 첫 장이 영상이면 자를 수 없으니 원본 비율만 고른다. */
export function ratioChoices(firstIsVideo: boolean): RatioChoice[] {
  return firstIsVideo ? ['original'] : ['original', '1:1', '4:5'];
}
