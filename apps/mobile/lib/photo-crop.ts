export type Size = { width: number; height: number };

/** 중심은 원본 기준 0~1. */
export interface Crop {
  centerX: number;
  centerY: number;
  zoom: number;
}

export const CENTERED: Crop = { centerX: 0.5, centerY: 0.5, zoom: 1 };
export const MAX_ZOOM = 4;

/**
 * 확대 1배일 때 원본 안에 들어가는 `ratio`(너비/높이) 비율의 가장 큰 사각형을 zoom으로 나눈 크기.
 * 편집 화면 미리보기가 UI 스레드에서 같은 식을 쓰도록 worklet으로 둔다.
 */
export function rectSize(size: Size, ratio: number, zoom: number): Size {
  'worklet';
  const base =
    size.width / size.height >= ratio
      ? { width: size.height * ratio, height: size.height }
      : { width: size.width, height: size.width / ratio };
  return { width: base.width / zoom, height: base.height / zoom };
}

function clampBetween(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 확대를 1~4로 맞추고, 사각형이 원본 밖으로 나가지 않게 중심을 끌어당긴다. */
export function clampCrop(size: Size, ratio: number, crop: Crop): Crop {
  const zoom = clampBetween(crop.zoom, 1, MAX_ZOOM);
  const rect = rectSize(size, ratio, zoom);
  const halfX = rect.width / 2 / size.width;
  const halfY = rect.height / 2 / size.height;
  return {
    centerX: clampBetween(crop.centerX, halfX, 1 - halfX),
    centerY: clampBetween(crop.centerY, halfY, 1 - halfY),
    zoom,
  };
}

/** 원본 픽셀 기준 자를 사각형. 정수이고 항상 원본 안에 있으며 한 변이 1px 아래로 내려가지 않는다. */
export function cropRect(
  size: Size,
  ratio: number,
  crop: Crop,
): { originX: number; originY: number; width: number; height: number } {
  const clamped = clampCrop(size, ratio, crop);
  const rect = rectSize(size, ratio, clamped.zoom);
  const width = clampBetween(Math.round(rect.width), 1, size.width);
  const height = clampBetween(Math.round(rect.height), 1, size.height);
  return {
    originX: clampBetween(Math.round(clamped.centerX * size.width - width / 2), 0, size.width - width),
    originY: clampBetween(Math.round(clamped.centerY * size.height - height / 2), 0, size.height - height),
    width,
    height,
  };
}
