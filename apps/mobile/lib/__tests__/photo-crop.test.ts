import { CENTERED, clampCrop, cropRect } from '@/lib/photo-crop';

const size = { width: 4000, height: 3000 };

describe('cropRect', () => {
  it('takes the largest centered square at zoom 1', () => {
    expect(cropRect(size, 1, CENTERED)).toEqual({ originX: 500, originY: 0, width: 3000, height: 3000 });
  });

  it('shrinks the rect by the zoom', () => {
    expect(cropRect(size, 1, { ...CENTERED, zoom: 2 })).toEqual({
      originX: 1250,
      originY: 750,
      width: 1500,
      height: 1500,
    });
  });

  it('keeps a 4:5 rect inside a wide photo', () => {
    expect(cropRect(size, 0.8, CENTERED)).toEqual({ originX: 800, originY: 0, width: 2400, height: 3000 });
  });

  it('keeps a tiny photo at 4x zoom inside and at least 1px', () => {
    const rect = cropRect({ width: 300, height: 200 }, 1, { centerX: 1, centerY: 1, zoom: 4 });
    expect(rect.width).toBe(50);
    expect(rect.height).toBe(50);
    expect(rect.originX).toBeGreaterThanOrEqual(0);
    expect(rect.originY).toBeGreaterThanOrEqual(0);
    expect(rect.originX + rect.width).toBeLessThanOrEqual(300);
    expect(rect.originY + rect.height).toBeLessThanOrEqual(200);
  });
});

describe('clampCrop', () => {
  it('pulls the center back so the rect stays inside', () => {
    const crop = clampCrop(size, 1, { centerX: 0, centerY: 0, zoom: 1 });
    expect(crop).toEqual({ centerX: 0.375, centerY: 0.5, zoom: 1 });
  });

  it('clamps zoom to 1..4', () => {
    expect(clampCrop(size, 1, { ...CENTERED, zoom: 0.5 }).zoom).toBe(1);
    expect(clampCrop(size, 1, { ...CENTERED, zoom: 9 }).zoom).toBe(4);
  });
});
