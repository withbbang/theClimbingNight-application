import { CENTERED, clampCrop, cropRect, zoomAround } from '@/lib/photo-crop';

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

describe('zoomAround', () => {
  // 1080x720 사진을 309px 정사각 틀에 보인다. 1배에서 화면 1px = 원본 720/309px.
  const photo = { width: 1080, height: 720 };
  const frame = { width: 309, height: 309 };

  /** 틀 안 (x, y) 아래에 있는 원본 위치(0~1). CropFrame이 그리는 식과 같다. */
  function pointUnder(crop: { centerX: number; centerY: number; zoom: number }, x: number, y: number) {
    const scale = (frame.width * crop.zoom) / 720;
    return {
      u: crop.centerX + (x - frame.width / 2) / (photo.width * scale),
      v: crop.centerY + (y - frame.height / 2) / (photo.height * scale),
    };
  }

  it('keeps the photo point under the fingers in place while zooming in', () => {
    // given
    const from = { centerX: 0.5, centerY: 0.5, zoom: 1 };
    const focal = { x: 60, y: 250 };

    // when
    const next = zoomAround(photo, 1, frame, from, 2.5, focal);

    // then
    expect(next.zoom).toBe(2.5);
    const before = pointUnder(from, focal.x, focal.y);
    const after = pointUnder(next, focal.x, focal.y);
    expect(after.u).toBeCloseTo(before.u, 10);
    expect(after.v).toBeCloseTo(before.v, 10);
  });

  it('keeps the point in place while zooming out from an off-center crop', () => {
    // given
    const from = { centerX: 0.3, centerY: 0.7, zoom: 3 };
    const focal = { x: 280, y: 10 };

    // when
    const next = zoomAround(photo, 1, frame, from, 1.2, focal);

    // then
    const before = pointUnder(from, focal.x, focal.y);
    const after = pointUnder(next, focal.x, focal.y);
    expect(after.u).toBeCloseTo(before.u, 10);
    expect(after.v).toBeCloseTo(before.v, 10);
  });

  it('only changes the zoom when the fingers are at the frame center', () => {
    // given / when
    const next = zoomAround(photo, 1, frame, { centerX: 0.4, centerY: 0.6, zoom: 1 }, 2, {
      x: 154.5,
      y: 154.5,
    });

    // then
    expect(next).toEqual({ centerX: 0.4, centerY: 0.6, zoom: 2 });
  });

  it('leaves the center alone when the zoom does not change', () => {
    // given / when: 한도에 걸려 배율이 그대로면 중심도 움직이지 않는다.
    const from = { centerX: 0.4, centerY: 0.6, zoom: 4 };
    const next = zoomAround(photo, 1, frame, from, 4, { x: 0, y: 0 });

    // then
    expect(next).toEqual(from);
  });

  it('applies the same correction step by step as in one go', () => {
    // given: 핀치 업데이트는 직전 배율에서 다음 배율로 조금씩 온다.
    const from = { centerX: 0.5, centerY: 0.5, zoom: 1 };
    const focal = { x: 40, y: 200 };

    // when
    let stepped = from;
    for (const zoom of [1.2, 1.5, 1.9, 2.4]) stepped = zoomAround(photo, 1, frame, stepped, zoom, focal);
    const direct = zoomAround(photo, 1, frame, from, 2.4, focal);

    // then
    expect(stepped.centerX).toBeCloseTo(direct.centerX, 10);
    expect(stepped.centerY).toBeCloseTo(direct.centerY, 10);
  });
});
