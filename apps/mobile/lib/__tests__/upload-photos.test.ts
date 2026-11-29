import { ImageManipulator } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';

import { applyFilter } from '@/lib/apply-filter';
import { CENTERED, cropRect } from '@/lib/photo-crop';
import { FILTERS, filterMatrix } from '@/lib/photo-filters';
import { loadPhotoDraft, prepareEditedPhoto, preparePhoto } from '@/lib/upload-photos';

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: jest.fn() },
}));

jest.mock('@/lib/apply-filter', () => ({ applyFilter: jest.fn() }));
const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    delete: () => {
      mockDeleted.push(uri);
    },
  })),
}));

const apply = applyFilter as jest.Mock;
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
  apply.mockReset();
  mockDeleted.length = 0;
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

interface EditorRecord {
  /** 디코딩 컨텍스트가 받은 옵션. */
  decodeOptions: { maxWidth: number; maxHeight: number } | undefined;
  crop: jest.Mock;
  resize: jest.Mock;
  decoded: { width: number; height: number; release: jest.Mock };
  /** 자른 결과 판. */
  edited: { width: number; height: number; release: jest.Mock; saveAsync: jest.Mock };
  contexts: { release: jest.Mock }[];
}

/**
 * 편집 흐름용 가짜. 문자열 소스는 4096 안으로 디코딩하고, ImageRef 소스는 crop·resize를 기록해 크기에 반영한다.
 * `saveAsync`는 `savedSizes` 순서대로 파일 크기를 정한다.
 */
function fakeEditor(
  original: { width: number; height: number },
  savedSizes: number[],
  failSave = false,
): EditorRecord {
  const record = { crop: jest.fn(), resize: jest.fn(), contexts: [] } as unknown as EditorRecord;
  manipulate.mockImplementation((source: unknown, options?: { maxWidth: number; maxHeight: number }) => {
    const context = { release: jest.fn() } as Record<string, unknown>;
    record.contexts.push(context as { release: jest.Mock });
    if (typeof source === 'string') {
      record.decodeOptions = options;
      const scale = Math.min(1, (options?.maxWidth ?? Infinity) / original.width);
      const decoded = {
        width: Math.round(original.width * scale),
        height: Math.round(original.height * scale),
        release: jest.fn(),
      };
      record.decoded = decoded;
      context.renderAsync = jest.fn(async () => decoded);
      return context;
    }
    let size = { width: record.decoded.width, height: record.decoded.height };
    context.crop = jest.fn((rect: { width: number; height: number }) => {
      record.crop(rect);
      size = { width: rect.width, height: rect.height };
      return context;
    });
    context.resize = jest.fn((target: { width?: number; height?: number }) => {
      record.resize(target);
      const scale = target.width ? target.width / size.width : (target.height as number) / size.height;
      size = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
      return context;
    });
    context.renderAsync = jest.fn(async () => {
      let saves = 0;
      record.edited = {
        ...size,
        release: jest.fn(),
        saveAsync: jest.fn(async () => {
          if (failSave) throw new Error('save failed');
          const uri = `file:///cache/edited-${saves}.jpg`;
          fileSizes[uri] = savedSizes[saves];
          saves += 1;
          return { uri, ...size };
        }),
      };
      return record.edited;
    });
    return context;
  });
  return record;
}

const SOURCE = { uri: 'file:///picked/a.heic', previewUri: 'file:///cache/preview.jpg', width: 1080, height: 720 };

describe('prepareEditedPhoto', () => {
  it('crops in decoded pixels and resizes to 2048 on the long side', async () => {
    // given: 6000x4000 원본은 4096으로 디코딩돼 4096x2731이 된다.
    mockFetch();
    const editor = fakeEditor({ width: 6000, height: 4000 }, [2_000_000]);

    // when
    const prepared = await prepareEditedPhoto(SOURCE, 1, CENTERED, null);

    // then
    expect(editor.decodeOptions).toEqual({ maxWidth: 4096, maxHeight: 4096 });
    const rect = cropRect({ width: 4096, height: 2731 }, 1, CENTERED);
    expect(editor.crop).toHaveBeenCalledWith(rect);
    expect(editor.resize).toHaveBeenCalledWith({ width: 2048 });
    expect([prepared.width, prepared.height]).toEqual([2048, 2048]);
  });

  it('does not upscale a crop smaller than 2048', async () => {
    // given: 300x200 원본을 4배 확대해 자른다.
    mockFetch();
    const editor = fakeEditor({ width: 300, height: 200 }, [10_000]);

    // when
    await prepareEditedPhoto(SOURCE, 1.5, { centerX: 0.5, centerY: 0.5, zoom: 4 }, null);

    // then
    expect(editor.crop).toHaveBeenCalledTimes(1);
    expect(editor.resize).not.toHaveBeenCalled();
  });

  it('saves without Skia when there is no filter or strength is 0', async () => {
    // given
    mockFetch();
    for (const filter of [null, { id: FILTERS[0].id, strength: 0 }]) {
      const editor = fakeEditor({ width: 2000, height: 1000 }, [1_234_567]);

      // when
      const prepared = await prepareEditedPhoto(SOURCE, 2, CENTERED, filter);

      // then
      expect(apply).not.toHaveBeenCalled();
      expect(editor.edited.saveAsync).toHaveBeenCalledWith({ compress: 0.85, format: 'jpeg' });
      expect(prepared.byteSize).toBe(1_234_567);
    }
  });

  it('runs the filter on the cropped image and returns its size and bytes', async () => {
    // given
    mockFetch();
    const editor = fakeEditor({ width: 2000, height: 1000 }, [9_999]);
    const choice = { id: FILTERS[0].id, strength: 60 };
    apply.mockImplementation(async () => {
      fileSizes['file:///cache/filtered.jpg'] = 777_000;
      return { uri: 'file:///cache/filtered.jpg', width: 1000, height: 500 };
    });

    // when
    const prepared = await prepareEditedPhoto(SOURCE, 2, CENTERED, choice);

    // then: 중간 JPEG는 무손실에 가깝게(1) 저장하고, 필터는 그 파일에 건다.
    expect(editor.edited.saveAsync).toHaveBeenCalledWith({ compress: 1, format: 'jpeg' });
    expect(apply).toHaveBeenCalledWith('file:///cache/edited-0.jpg', filterMatrix(choice), 85);
    expect(prepared).toEqual({
      kind: 'photo',
      uri: 'file:///cache/filtered.jpg',
      width: 1000,
      height: 500,
      byteSize: 777_000,
      contentType: 'image/jpeg',
    });
  });

  it('retries the filtered photo at 0.7 when it is over 15MB', async () => {
    // given
    mockFetch();
    fakeEditor({ width: 2000, height: 1000 }, [9_999]);
    let calls = 0;
    apply.mockImplementation(async () => {
      const uri = `file:///cache/filtered-${calls}.jpg`;
      fileSizes[uri] = calls === 0 ? 15_728_641 : 15_728_640;
      calls += 1;
      return { uri, width: 1000, height: 500 };
    });

    // when
    const prepared = await prepareEditedPhoto(SOURCE, 2, CENTERED, { id: FILTERS[0].id, strength: 100 });

    // then
    expect(apply.mock.calls.map((call) => call[2])).toEqual([85, 70]);
    expect(prepared.uri).toBe('file:///cache/filtered-1.jpg');
  });

  it('deletes the oversized file before saving again at 0.7', async () => {
    // given
    mockFetch();
    fakeManipulator({ width: 2048, height: 2048 }, [15_728_641, 1_000]);

    // when
    await preparePhoto(asset(2048, 2048));

    // then
    expect(mockDeleted).toEqual(['file:///cache/saved-0.jpg']);
  });

  it('deletes the intermediate JPEG and releases images when the filter fails', async () => {
    // given
    mockFetch();
    const editor = fakeEditor({ width: 2000, height: 1000 }, [9_999]);
    apply.mockRejectedValue(new Error('skia failed'));

    // when
    await expect(
      prepareEditedPhoto(SOURCE, 2, CENTERED, { id: FILTERS[0].id, strength: 100 }),
    ).rejects.toThrow('skia failed');

    // then
    expect(mockDeleted).toEqual(['file:///cache/edited-0.jpg']);
    expect(editor.decoded.release).toHaveBeenCalled();
    expect(editor.edited.release).toHaveBeenCalled();
    for (const context of editor.contexts) expect(context.release).toHaveBeenCalled();
  });

  it('throws when the decoded image has no size', async () => {
    // given
    mockFetch();
    fakeEditor({ width: 0, height: 0 }, [1]);

    // when / then
    await expect(prepareEditedPhoto(SOURCE, 1, CENTERED, null)).rejects.toThrow(
      '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.',
    );
  });

  it('releases every native image even when saving fails', async () => {
    // given
    mockFetch();
    const editor = fakeEditor({ width: 2000, height: 1000 }, [1], true);

    // when
    await expect(prepareEditedPhoto(SOURCE, 2, CENTERED, null)).rejects.toThrow('save failed');

    // then
    expect(editor.decoded.release).toHaveBeenCalled();
    expect(editor.edited.release).toHaveBeenCalled();
    for (const context of editor.contexts) expect(context.release).toHaveBeenCalled();
  });
});

describe('loadPhotoDraft', () => {
  it('builds a 1080 preview with the oriented size', async () => {
    // given: 4032x3024 사진은 미리보기 판이 1080x810이다.
    mockFetch();
    fakeManipulator({ width: 4032, height: 3024 }, [300_000]);

    // when
    const draft = await loadPhotoDraft(asset(4032, 3024));

    // then
    expect(manipulate).toHaveBeenCalledWith('file:///picked/a.heic', { maxWidth: 1080, maxHeight: 1080 });
    expect(draft).toEqual({
      uri: 'file:///picked/a.heic',
      previewUri: 'file:///cache/saved-0.jpg',
      width: 1080,
      height: 810,
    });
  });

  it('fails when the preview file is empty', async () => {
    // given
    mockFetch();
    fakeManipulator({ width: 4032, height: 3024 }, [0]);

    // when / then
    await expect(loadPhotoDraft(asset(4032, 3024))).rejects.toThrow(
      '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.',
    );
  });
});
