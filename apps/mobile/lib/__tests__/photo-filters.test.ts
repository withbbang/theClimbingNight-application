import { FILTERS, IDENTITY, filterMatrix } from '@/lib/photo-filters';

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
