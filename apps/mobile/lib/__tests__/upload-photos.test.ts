import { ImageManipulator } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';

import { preparePhoto } from '@/lib/upload-photos';

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: jest.fn() },
}));

const manipulate = ImageManipulator.manipulate as jest.Mock;

/** 저장한 파일의 크기. fetch(file://…)로 읽는다. */
let fileSizes: Record<string, number>;

/** 네이티브처럼 maxWidth·maxHeight 안으로 비율을 지켜 줄이고, 작으면 그대로 둔다. */
function fakeManipulator(source: { width: number; height: number }, savedSizes: number[]) {
  manipulate.mockImplementation(
    (_uri: string, options: { maxWidth: number; maxHeight: number }) => {
      const scale = Math.min(1, options.maxWidth / source.width, options.maxHeight / source.height);
      const width = Math.round(source.width * scale);
      const height = Math.round(source.height * scale);
      let saves = 0;
      const image = {
        width,
        height,
        release: jest.fn(),
        saveAsync: jest.fn(async () => {
          const uri = `file:///cache/saved-${saves}.jpg`;
          fileSizes[uri] = savedSizes[saves];
          saves += 1;
          return { uri, width, height };
        }),
      };
      return { renderAsync: jest.fn(async () => image), release: jest.fn() };
    },
  );
}

function asset(width: number, height: number): ImagePickerAsset {
  return { uri: 'file:///picked/a.heic', width, height };
}

/** file://은 저장한 파일을 돌려준다. */
function mockFetch() {
  globalThis.fetch = jest.fn(async (url: string) =>
    new Response(new Uint8Array(fileSizes[url] ?? 3)),
  ) as unknown as typeof fetch;
}

beforeEach(() => {
  fileSizes = {};
  manipulate.mockReset();
});

describe('preparePhoto', () => {
  it('resizes only when the long side is over 2048', async () => {
    // given: 긴 변이 넘는 사진, 딱 2048인 사진, 작은 사진
    mockFetch();
    const cases = [
      { source: asset(4032, 3024), expected: [2048, 1536] },
      { source: asset(3024, 4032), expected: [1536, 2048] },
      { source: asset(2048, 1000), expected: [2048, 1000] },
      { source: asset(1600, 1200), expected: [1600, 1200] },
    ];

    for (const { source, expected } of cases) {
      fakeManipulator(source, [2_000_000]);

      // when
      const prepared = await preparePhoto(source);

      // then
      expect(manipulate).toHaveBeenLastCalledWith(source.uri, { maxWidth: 2048, maxHeight: 2048 });
      expect([prepared.width, prepared.height]).toEqual(expected);
    }
  });

  it('saves as JPEG 0.85 and measures the saved file', async () => {
    // given
    mockFetch();
    fakeManipulator(asset(4032, 3024), [2_345_678]);

    // when
    const prepared = await preparePhoto(asset(4032, 3024));

    // then
    const image = await manipulate.mock.results[0].value.renderAsync();
    expect(image.saveAsync).toHaveBeenCalledWith({ compress: 0.85, format: 'jpeg' });
    expect(prepared).toEqual({
      kind: 'photo',
      uri: 'file:///cache/saved-0.jpg',
      width: 2048,
      height: 1536,
      byteSize: 2_345_678,
      contentType: 'image/jpeg',
    });
  });

  it('saves again at 0.7 when the first file is over 15MB', async () => {
    // given: 첫 저장이 한도보다 1바이트 크다.
    mockFetch();
    fakeManipulator(asset(2048, 2048), [15_728_641, 15_728_640]);

    // when
    const prepared = await preparePhoto(asset(2048, 2048));

    // then
    const image = await manipulate.mock.results[0].value.renderAsync();
    expect(image.saveAsync).toHaveBeenLastCalledWith({ compress: 0.7, format: 'jpeg' });
    expect(prepared.byteSize).toBe(15_728_640);
    expect(prepared.uri).toBe('file:///cache/saved-1.jpg');
  });

  it('throws when it is still over 15MB at 0.7', async () => {
    // given
    mockFetch();
    fakeManipulator(asset(2048, 2048), [15_728_641, 15_728_641]);

    // when / then
    await expect(preparePhoto(asset(2048, 2048))).rejects.toThrow(
      '사진이 너무 커서 올릴 수 없어요. 다른 사진을 골라 주세요.',
    );
  });

  it('fails without saving again when the saved file is empty', async () => {
    // given
    mockFetch();
    fakeManipulator(asset(2048, 2048), [0, 1000]);

    // when / then: 크기 문제가 아니므로 0.7로 다시 저장하지 않는다.
    await expect(preparePhoto(asset(2048, 2048))).rejects.toThrow(
      '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.',
    );
    const image = await manipulate.mock.results[0].value.renderAsync();
    expect(image.saveAsync).toHaveBeenCalledTimes(1);
  });
});
