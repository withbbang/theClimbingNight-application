import { Skia } from '@shopify/react-native-skia';

import { writeSrgbJpeg } from '@/lib/apply-filter';
import { P3_TO_SRGB_LINEAR } from '@/lib/photo-filters';

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: jest.fn().mockImplementation((_dir: string, name: string) => ({
    uri: `file:///cache/${name}`,
    write: jest.fn(),
  })),
}));

/** 그린 순서를 남기는 가짜 Skia. 색 필터는 만든 방법을 이름으로 남긴다. */
function fakeSkia({ wide, gpuOut = true }: { wide: boolean; gpuOut?: boolean }) {
  const draws: { surface: string; image: string; filter: unknown }[] = [];
  const disposed: string[] = [];
  function surface(name: string) {
    let painted: { image: string; filter: unknown } | null = null;
    return {
      getCanvas: () => ({
        drawImage: (
          image: { name: string },
          _x: number,
          _y: number,
          paint: { filter: unknown },
        ) => {
          painted = { image: image.name, filter: paint.filter };
          draws.push({ surface: name, image: image.name, filter: paint.filter });
        },
      }),
      flush: jest.fn(),
      makeImageSnapshot: () => ({
        name: `${name}-snapshot(${painted?.image})`,
        makeNonTextureImage: () => ({
          name: `${name}-flat(${painted?.image})`,
          dispose: () => disposed.push(`${name}-flat`),
        }),
        encodeToBytes: () => new Uint8Array([1, 2, 3]),
        dispose: () => disposed.push(`${name}-snapshot`),
      }),
      dispose: () => disposed.push(name),
    };
  }
  const offscreen = jest.fn((_w: number, _h: number, opts?: { colorSpace: string }) => {
    if (opts?.colorSpace === 'display-p3') return wide ? surface('p3') : null;
    return gpuOut ? surface('out') : null;
  });
  const mocked = Skia as unknown as Record<string, unknown>;
  mocked.Data = { fromURI: jest.fn(async () => ({ dispose: jest.fn() })) };
  mocked.Image = {
    MakeImageFromEncoded: () => ({
      name: 'source',
      width: () => 400,
      height: () => 300,
      dispose: () => disposed.push('source'),
    }),
  };
  mocked.Surface = { MakeOffscreen: offscreen, Make: jest.fn(() => surface('cpu')) };
  mocked.Paint = () => {
    const paint = {
      filter: null as unknown,
      setColorFilter: (filter: unknown) => {
        paint.filter = filter;
      },
      dispose: jest.fn(),
    };
    return paint;
  };
  mocked.ColorFilter = {
    MakeMatrix: (matrix: number[]) => ({ matrix, dispose: jest.fn() }),
    MakeSRGBToLinearGamma: () => ({ name: 'toLinear', dispose: jest.fn() }),
    MakeLinearToSRGBGamma: () => ({ name: 'toSrgbGamma', dispose: jest.fn() }),
    MakeCompose: (outer: unknown, inner: unknown) => ({ outer, inner, dispose: jest.fn() }),
  };
  return { draws, disposed, offscreen };
}

const WARM = [1.08, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 1, 0];

/** 안쪽부터 적용 순서대로 편다. */
function steps(filter: unknown): unknown[] {
  const node = filter as { outer?: unknown; inner?: unknown; matrix?: number[]; name?: string };
  if (node.outer && node.inner) return [...steps(node.inner), ...steps(node.outer)];
  return [node.name ?? node.matrix];
}

it('converts through Display P3 to sRGB values before applying the filter matrix', async () => {
  // given
  const skia = fakeSkia({ wide: true });

  // when
  const result = await writeSrgbJpeg('file:///cache/edited.jpg', WARM, 85);

  // then: 첫 표면은 내장 프로필을 P3로 바꾸고, 둘째 표면(색 공간 없음)에서 sRGB로 옮긴 뒤 행렬을 건다.
  expect(skia.offscreen).toHaveBeenNthCalledWith(1, 400, 300, { colorSpace: 'display-p3' });
  expect(skia.draws[0]).toEqual({ surface: 'p3', image: 'source', filter: null });
  expect(skia.draws[1].surface).toBe('out');
  expect(skia.draws[1].image).toBe('p3-snapshot(source)');
  expect(steps(skia.draws[1].filter)).toEqual(['toLinear', P3_TO_SRGB_LINEAR, 'toSrgbGamma', WARM]);
  expect(result).toEqual({
    uri: expect.stringMatching(/^file:\/\/\/cache\/.+\.jpg$/),
    width: 400,
    height: 300,
  });
});

it('only converts to sRGB when there is no filter', async () => {
  // given
  const skia = fakeSkia({ wide: true });

  // when
  await writeSrgbJpeg('file:///cache/edited.jpg', null, 85);

  // then
  expect(steps(skia.draws[1].filter)).toEqual(['toLinear', P3_TO_SRGB_LINEAR, 'toSrgbGamma']);
});

it('draws the source as is with only the filter when a P3 surface cannot be made', async () => {
  // given
  const skia = fakeSkia({ wide: false });

  // when
  await writeSrgbJpeg('file:///cache/edited.jpg', WARM, 85);

  // then: 변환할 수 없으면 값을 그대로 둔다(미리보기도 같은 길로 만들어져 결과와 같다).
  expect(skia.draws).toHaveLength(1);
  expect(skia.draws[0].image).toBe('source');
  expect(steps(skia.draws[0].filter)).toEqual([WARM]);
});

it('disposes every Skia object', async () => {
  // given
  const skia = fakeSkia({ wide: true });

  // when
  await writeSrgbJpeg('file:///cache/edited.jpg', WARM, 85);

  // then
  expect(skia.disposed).toEqual(
    expect.arrayContaining(['p3', 'p3-snapshot', 'out', 'out-snapshot', 'source']),
  );
});

it('flattens the GPU snapshot before drawing onto a CPU output surface', async () => {
  // given: P3 표면은 GPU, 출력 표면만 CPU로 대신한다.
  const skia = fakeSkia({ wide: true, gpuOut: false });

  // when
  await writeSrgbJpeg('file:///cache/edited.jpg', WARM, 85);

  // then
  expect(skia.draws[1].surface).toBe('cpu');
  expect(skia.draws[1].image).toBe('p3-flat(source)');
  expect(skia.disposed).toContain('p3-flat');
});

it('draws the GPU snapshot as is when the output surface is also GPU', async () => {
  // given
  const skia = fakeSkia({ wide: true });

  // when
  await writeSrgbJpeg('file:///cache/edited.jpg', WARM, 85);

  // then
  expect(skia.draws[1].image).toBe('p3-snapshot(source)');
});
