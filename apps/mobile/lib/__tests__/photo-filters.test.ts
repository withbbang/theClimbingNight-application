import { FILTERS, IDENTITY, P3_TO_SRGB_LINEAR, filterMatrix } from '@/lib/photo-filters';

describe('filterMatrix', () => {
  it('returns null for no filter and for strength 0', () => {
    expect(filterMatrix(null)).toBeNull();
    expect(filterMatrix({ id: FILTERS[0].id, strength: 0 })).toBeNull();
  });

  it('returns the filter matrix at strength 100', () => {
    const filter = FILTERS[1];
    expect(filterMatrix({ id: filter.id, strength: 100 })).toEqual([...filter.matrix]);
  });

  it('blends halfway to identity at strength 50', () => {
    const filter = FILTERS[0];
    const matrix = filterMatrix({ id: filter.id, strength: 50 }) as number[];
    matrix.forEach((value, index) => {
      expect(value).toBeCloseTo((IDENTITY[index] + filter.matrix[index]) / 2, 10);
    });
  });
});

describe('FILTERS', () => {
  it('defines every filter with 20 numbers and a unique id', () => {
    for (const filter of FILTERS) {
      expect(filter.matrix).toHaveLength(20);
      expect(filter.matrix.every(Number.isFinite)).toBe(true);
    }
    expect(new Set(FILTERS.map((filter) => filter.id)).size).toBe(FILTERS.length);
  });
});

describe('P3_TO_SRGB_LINEAR', () => {
  /** 4x5 행렬을 선형 RGB 한 점에 적용한다(알파·더하기 없음). */
  function apply(rgb: [number, number, number]) {
    return [0, 1, 2].map((row) =>
      rgb.reduce((sum, value, col) => sum + P3_TO_SRGB_LINEAR[row * 5 + col] * value, 0),
    );
  }

  it('keeps white and leaves alpha alone', () => {
    // given / when
    const white = apply([1, 1, 1]);

    // then
    white.forEach((value) => expect(value).toBeCloseTo(1, 4));
    expect(P3_TO_SRGB_LINEAR.slice(15)).toEqual([0, 0, 0, 1, 0]);
  });

  it('maps the Display P3 red primary outside sRGB to the known linear sRGB value', () => {
    // given / when
    const red = apply([1, 0, 0]);

    // then: 표준 D65 행렬(P3 → XYZ → sRGB) 값
    expect(red[0]).toBeCloseTo(1.2249, 3);
    expect(red[1]).toBeCloseTo(-0.0421, 3);
    expect(red[2]).toBeCloseTo(-0.0196, 3);
  });
});
