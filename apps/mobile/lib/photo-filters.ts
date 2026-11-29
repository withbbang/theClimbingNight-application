/** 사진 필터 정의. 필터는 4x5 색 행렬(행 우선, 곱 16개 + 더하기 4개)이고 Skia `ColorFilter.MakeMatrix`에 그대로 넣는다. */

export type FilterId = string;

export interface PhotoFilter {
  id: FilterId;
  label: string;
  /** 길이 20. 행은 R·G·B·A 순이고, 각 행의 마지막 값은 0~1 기준 더하기. */
  matrix: readonly number[];
}

/** 고른 필터와 세기(0~100 정수). */
export interface FilterChoice {
  id: FilterId;
  strength: number;
}

/** 아무것도 바꾸지 않는 행렬. 세기를 섞을 때 기준이다. */
export const IDENTITY: readonly number[] = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

/**
 * 선형 Display P3 → 선형 sRGB 4x5 행렬(두 색 공간의 원색·D65 백색점으로 계산, 각 행의 합 1).
 * 저장할 때 P3로 받은 값을 sRGB로 옮기는 데 쓴다(`lib/apply-filter.ts`). sRGB 밖의 색은 Skia 행렬 필터가 0~1로 자른다.
 */
export const P3_TO_SRGB_LINEAR: readonly number[] = [
  1.22494, -0.22494, 0, 0, 0,
  -0.042057, 1.042057, 0, 0, 0,
  -0.019638, -0.078636, 1.098274, 0, 0,
  0, 0, 0, 1, 0,
];

const LUMA = { r: 0.2126, g: 0.7152, b: 0.0722 };

/** 채도 `s`배(0이면 흑백, 1이면 그대로). */
function saturation(s: number): number[] {
  const { r, g, b } = LUMA;
  return [
    r * (1 - s) + s, g * (1 - s), b * (1 - s), 0, 0,
    r * (1 - s), g * (1 - s) + s, b * (1 - s), 0, 0,
    r * (1 - s), g * (1 - s), b * (1 - s) + s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

/** 대비 `c`배와 밝기 이동 `shift`. 중간 회색(0.5)을 기준으로 늘리거나 줄인다. */
function contrast(c: number, shift = 0): number[] {
  const offset = 0.5 * (1 - c) + shift;
  return [
    c, 0, 0, 0, offset,
    0, c, 0, 0, offset,
    0, 0, c, 0, offset,
    0, 0, 0, 1, 0,
  ];
}

/** 채널별 배율과 더하기. */
function tint(r: number, g: number, b: number, shift = 0): number[] {
  return [
    r, 0, 0, 0, shift,
    0, g, 0, 0, shift,
    0, 0, b, 0, shift,
    0, 0, 0, 1, 0,
  ];
}

/** 행렬 두 개를 이어 적용한다(`first` 다음 `second`). */
function chain(first: readonly number[], second: readonly number[]): number[] {
  const out: number[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      let sum = col === 4 ? second[row * 5 + 4] : 0;
      for (let k = 0; k < 4; k += 1) {
        sum += second[row * 5 + k] * first[k * 5 + col];
      }
      out.push(sum);
    }
  }
  return out;
}

/** 벽 사진(색 홀드·체육관 조명)에 맞춘 필터. "없음"은 목록에 넣지 않는다. */
export const FILTERS: readonly PhotoFilter[] = [
  { id: 'mono', label: '흑백', matrix: saturation(0) },
  // 색 홀드가 또렷하게 보이도록 채도를 올린다.
  { id: 'vivid', label: '선명하게', matrix: chain(saturation(1.45), contrast(1.08)) },
  // 형광등·LED의 푸른 기운을 덜고 따뜻하게.
  { id: 'warm', label: '따뜻하게', matrix: tint(1.08, 1.0, 0.9) },
  { id: 'cool', label: '차갑게', matrix: tint(0.92, 1.0, 1.08) },
  { id: 'contrast', label: '고대비', matrix: contrast(1.3) },
  // 어두운 벽 사진을 끌어올린다.
  { id: 'bright', label: '밝게', matrix: chain(contrast(1.05), tint(1.12, 1.12, 1.12, 0.03)) },
  { id: 'soft', label: '부드럽게', matrix: chain(saturation(0.85), contrast(0.85, 0.05)) },
  { id: 'vintage', label: '빈티지', matrix: chain(saturation(0.7), tint(1.08, 1.0, 0.85, 0.03)) },
];

/** 적용할 색 행렬. 필터가 없거나 세기가 0이면 `null`(Skia를 거치지 않는다). 세기는 `IDENTITY`와 섞는다. */
export function filterMatrix(choice: FilterChoice | null): number[] | null {
  if (!choice || choice.strength <= 0) return null;
  const filter = FILTERS.find((candidate) => candidate.id === choice.id);
  if (!filter) return null;
  const t = Math.min(100, choice.strength) / 100;
  return filter.matrix.map((value, index) => IDENTITY[index] + (value - IDENTITY[index]) * t);
}
