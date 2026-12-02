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

/**
 * 틀 안 `focal`(틀 왼쪽 위 기준 px, 핀치 `focalX`·`focalY`) 아래의 사진 지점이 그대로 있도록
 * 배율을 `crop.zoom`에서 `zoom`으로 바꾼다. 틀(`frame`)은 `ratio` 비율이고 1배에서 `rectSize(size, ratio, 1)`을 꽉 채운다.
 * 화면 1px = 원본 `base.width / (frame.width × zoom)`px 이라, 중심은 초점이 틀 가운데서 떨어진 만큼
 * 두 배율의 원본 길이 차이로 옮긴다. 배율 변화만 반영하고 손가락 이동은 끌기(pan)가 따로 더한다.
 */
export function zoomAround(
  size: Size,
  ratio: number,
  frame: Size,
  crop: Crop,
  zoom: number,
  focal: { x: number; y: number },
): Crop {
  'worklet';
  const base = rectSize(size, ratio, 1);
  // 원본 0~1 단위로 화면 1px의 길이 × 배율. 배율로 나누면 그 배율에서의 길이다.
  const perPxX = base.width / frame.width / size.width;
  const perPxY = base.height / frame.height / size.height;
  const shrink = 1 / crop.zoom - 1 / zoom;
  return {
    centerX: crop.centerX + (focal.x - frame.width / 2) * perPxX * shrink,
    centerY: crop.centerY + (focal.y - frame.height / 2) * perPxY * shrink,
    zoom,
  };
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
    originX: clampBetween(
      Math.round(clamped.centerX * size.width - width / 2),
      0,
      size.width - width,
    ),
    originY: clampBetween(
      Math.round(clamped.centerY * size.height - height / 2),
      0,
      size.height - height,
    ),
    width,
    height,
  };
}
