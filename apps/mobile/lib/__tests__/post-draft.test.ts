import { CENTERED } from '@/lib/photo-crop';
import {
  addItem,
  applyEditorResult,
  dropVideo,
  draftRatio,
  needsProcessing,
  removeItem,
  resolveVideo,
  setPrepared,
  setRatio,
  toPreparedMedia,
  type MediaDraft,
  type PhotoDraft,
  type PostDraft,
} from '@/lib/post-draft';
import type { PreparedPhoto } from '@/lib/upload-photos';
import type { PreparedVideo } from '@/lib/prepare-video';

const ZOOMED = { centerX: 0.3, centerY: 0.6, zoom: 2 };
const FILTER = { id: 'warm', strength: 50 };

const prepared = (id: string) => ({ kind: 'photo', uri: `file://${id}` }) as unknown as PreparedPhoto;

function photo(id: string, width = 4000, height = 3000, extra: Partial<PhotoDraft> = {}): PhotoDraft {
  return {
    kind: 'photo',
    id,
    source: { uri: `file://${id}`, previewUri: `file://${id}-p`, width, height },
    crop: ZOOMED,
    filter: null,
    prepared: prepared(id),
    ...extra,
  };
}

const pending = (id: string, width = 1920, height = 1080): MediaDraft => ({
  kind: 'pending-video',
  id,
  width,
  height,
});

const preparedVideo = (width: number, height: number) =>
  ({ kind: 'video', uri: 'file://v.mp4', width, height }) as unknown as PreparedVideo;

const draftOf = (items: MediaDraft[], ratio: PostDraft['ratio'] = 'original'): PostDraft => ({ items, ratio });

const photos = (draft: PostDraft) => draft.items.filter((item): item is PhotoDraft => item.kind === 'photo');

describe('removeItem', () => {
  it('resets crops and prepared photos when removing the first photo changes the original ratio', () => {
    // given 가로 4:3 첫 장, 세로 3:4 둘째 장
    const draft = draftOf([photo('a', 4000, 3000), photo('b', 3000, 4000)]);

    // when
    const result = removeItem(draft, 'a');

    // then
    expect(result.cropsReset).toBe(true);
    expect(result.draft.items).toHaveLength(1);
    expect(photos(result.draft)[0].crop).toEqual(CENTERED);
    expect(photos(result.draft)[0].prepared).toBeNull();
  });

  it('keeps crops when the removed first photo had the same ratio as the next', () => {
    const draft = draftOf([photo('a', 4000, 3000), photo('b', 2000, 1500)]);

    const result = removeItem(draft, 'a');

    expect(result.cropsReset).toBe(false);
    expect(photos(result.draft)[0].crop).toEqual(ZOOMED);
    expect(photos(result.draft)[0].prepared).not.toBeNull();
  });

  it('keeps crops in 1:1 when the first photo changes', () => {
    const draft = draftOf([photo('a', 4000, 3000), photo('b', 3000, 4000)], '1:1');

    const result = removeItem(draft, 'a');

    expect(result.cropsReset).toBe(false);
    expect(result.draft.ratio).toBe('1:1');
    expect(photos(result.draft)[0].crop).toEqual(ZOOMED);
    expect(photos(result.draft)[0].prepared).not.toBeNull();
  });

  it('falls back to original and resets when a video becomes first', () => {
    const draft = draftOf([photo('a'), pending('v'), photo('b')], '4:5');

    const result = removeItem(draft, 'a');

    expect(result.draft.ratio).toBe('original');
    expect(result.cropsReset).toBe(true);
    expect(photos(result.draft)[0].crop).toEqual(CENTERED);
    expect(photos(result.draft)[0].prepared).toBeNull();
  });

  it('does not mutate the input', () => {
    const draft = draftOf([photo('a', 4000, 3000), photo('b', 3000, 4000)]);
    const snapshot = JSON.stringify(draft);

    removeItem(draft, 'a');

    expect(JSON.stringify(draft)).toBe(snapshot);
  });
});

describe('resolveVideo / dropVideo', () => {
  it('recomputes the ratio when a pending first video resolves with another size', () => {
    const draft = draftOf([pending('v', 1920, 1080), photo('b')]);

    const result = resolveVideo(draft, 'v', preparedVideo(1080, 1920));

    expect(result.draft.items[0]).toEqual({ kind: 'video', id: 'v', video: preparedVideo(1080, 1920) });
    expect(draftRatio(result.draft)).toBe(0.8);
    expect(result.cropsReset).toBe(true);
    expect(photos(result.draft)[0].crop).toEqual(CENTERED);
  });

  it('keeps crops when a pending first video resolves with the same ratio', () => {
    const draft = draftOf([pending('v', 1920, 1080), photo('b')]);

    const result = resolveVideo(draft, 'v', preparedVideo(1920, 1080));

    expect(result.cropsReset).toBe(false);
    expect(photos(result.draft)[0].crop).toEqual(ZOOMED);
  });

  it('keeps crops when the compressed first video rounds its size to a nearly equal ratio', () => {
    // given 고른 영상 1998×1080(1.85)을 긴 변 1280으로 줄이면 짝수로 맞춰 1280×692(1.8497)가 된다.
    const draft = draftOf([pending('v', 1998, 1080), photo('b')]);

    // when
    const result = resolveVideo(draft, 'v', preparedVideo(1280, 692));

    // then
    expect(result.cropsReset).toBe(false);
    expect(photos(result.draft)[0].crop).toEqual(ZOOMED);
    expect(photos(result.draft)[0].prepared).not.toBeNull();
  });

  it('drops a failed video and applies the first-item rule', () => {
    const draft = draftOf([pending('v', 1920, 1080), photo('b', 3000, 4000)]);

    const result = dropVideo(draft, 'v');

    expect(result.draft.items.map((item) => item.id)).toEqual(['b']);
    expect(result.cropsReset).toBe(true);
    expect(photos(result.draft)[0].crop).toEqual(CENTERED);
  });
});

describe('setRatio', () => {
  it('resets every crop but keeps filters when the ratio changes', () => {
    const draft = draftOf([photo('a', 4000, 3000, { filter: FILTER }), photo('b')]);

    const result = setRatio(draft, '1:1');

    expect(result.ratio).toBe('1:1');
    for (const item of photos(result)) {
      expect(item.crop).toEqual(CENTERED);
      expect(item.prepared).toBeNull();
    }
    expect(photos(result)[0].filter).toEqual(FILTER);
  });

  it('ignores a ratio that the first video does not allow', () => {
    const draft = draftOf([pending('v'), photo('b')]);

    expect(setRatio(draft, '1:1')).toBe(draft);
  });
});

describe('applyEditorResult', () => {
  it('applies editor photos and clears prepared only for the changed ones', () => {
    const draft = draftOf([photo('a'), photo('b'), photo('c')]);
    const edited = [
      photo('a'),
      photo('b', 4000, 3000, { crop: { ...ZOOMED, zoom: 3 } }),
      photo('c', 4000, 3000, { filter: FILTER }),
      photo('gone'),
    ];

    const result = applyEditorResult(draft, edited, 'original', draftRatio(draft));

    expect(result.cropsReset).toBe(false);
    const [a, b, c] = photos(result.draft);
    expect(a.prepared).not.toBeNull();
    expect(b.prepared).toBeNull();
    expect(b.crop.zoom).toBe(3);
    expect(c.prepared).toBeNull();
    expect(c.filter).toEqual(FILTER);
    expect(result.draft.items).toHaveLength(3);
  });

  it('applies the first-item rule when the first item changed while the editor was open', () => {
    // given 편집기는 4:3(원본)으로 열렸다가 그 사이 첫 장이 세로 사진으로 바뀜
    const editorValue = 4 / 3;
    const draft = draftOf([photo('b', 3000, 4000), photo('c')]);
    const edited = [photo('b', 3000, 4000, { crop: { ...ZOOMED, zoom: 3 } }), photo('c')];

    const result = applyEditorResult(draft, edited, 'original', editorValue);

    expect(result.cropsReset).toBe(true);
    for (const item of photos(result.draft)) {
      expect(item.crop).toEqual(CENTERED);
      expect(item.prepared).toBeNull();
    }
  });

  it('keeps crops when the first video finished compressing with a nearly equal ratio while editing', () => {
    // given 편집기는 대기 영상 1998×1080 기준으로 열렸고, 그 사이 1280×692로 줄었다.
    const editorValue = draftRatio(draftOf([pending('v', 1998, 1080)]));
    const draft = draftOf([{ kind: 'video', id: 'v', video: preparedVideo(1280, 692) }, photo('b')]);

    // when
    const result = applyEditorResult(draft, [photo('b')], 'original', editorValue);

    // then
    expect(result.cropsReset).toBe(false);
    expect(photos(result.draft)[0].crop).toEqual(ZOOMED);
  });

  it('uses original when the first item became a video while the editor was open', () => {
    const draft = draftOf([pending('v'), photo('b')]);

    const result = applyEditorResult(draft, [photo('b')], '1:1', 1);

    expect(result.draft.ratio).toBe('original');
    expect(result.cropsReset).toBe(true);
  });

  it('clears every prepared photo when the editor changed the ratio', () => {
    const draft = draftOf([photo('a', 4000, 3000, { crop: CENTERED }), photo('b', 4000, 3000, { crop: CENTERED })]);
    const edited = [photo('a', 4000, 3000, { crop: CENTERED }), photo('b', 4000, 3000, { crop: ZOOMED })];

    const result = applyEditorResult(draft, edited, '1:1', 1);

    expect(result.draft.ratio).toBe('1:1');
    expect(result.cropsReset).toBe(false);
    expect(photos(result.draft).every((item) => item.prepared === null)).toBe(true);
  });
});

describe('needsProcessing / toPreparedMedia', () => {
  it('returns null from toPreparedMedia while a photo is unprocessed or a video is pending', () => {
    const unprocessed = draftOf([photo('a', 4000, 3000, { prepared: null })]);
    const withPending = draftOf([photo('a'), pending('v')]);

    expect(toPreparedMedia(unprocessed)).toBeNull();
    expect(toPreparedMedia(withPending)).toBeNull();
    expect(needsProcessing(unprocessed).map((item) => item.id)).toEqual(['a']);
  });

  it('returns prepared media in order when everything is ready', () => {
    const draft = draftOf([photo('a'), { kind: 'video', id: 'v', video: preparedVideo(1, 1) }]);

    expect(toPreparedMedia(draft)).toEqual([prepared('a'), preparedVideo(1, 1)]);
    expect(needsProcessing(draft)).toEqual([]);
  });
});

describe('addItem', () => {
  it('appends in order and keeps the ratio', () => {
    const draft = draftOf([photo('a')], '1:1');

    const result = addItem(draft, pending('v'));

    expect(result.items.map((item) => item.id)).toEqual(['a', 'v']);
    expect(result.ratio).toBe('1:1');
  });

  it('falls back to original when a video becomes the first item', () => {
    const result = addItem(draftOf([], '4:5'), pending('v'));

    expect(result.ratio).toBe('original');
  });
});

describe('setPrepared', () => {
  const unprocessed = (id: string, extra: Partial<PhotoDraft> = {}) =>
    photo(id, 4000, 3000, { prepared: null, ...extra });

  it('stores the result when nothing changed while processing', () => {
    const basis = unprocessed('a');
    const draft = draftOf([basis, unprocessed('b')]);

    const result = setPrepared(draft, basis, draftRatio(draft), prepared('a'));

    expect(result && photos(result)[0].prepared).toEqual(prepared('a'));
    expect(result && photos(result)[1].prepared).toBeNull();
  });

  it('stores the result when the first video ratio only moved by rounding', () => {
    const basis = unprocessed('a');
    const ratio = draftRatio(draftOf([pending('v', 1998, 1080), basis]));
    const draft = draftOf([{ kind: 'video', id: 'v', video: preparedVideo(1280, 692) }, basis]);

    const result = setPrepared(draft, basis, ratio, prepared('a'));

    expect(result && photos(result)[0].prepared).toEqual(prepared('a'));
  });

  it('returns null when the photo was removed, re-edited or the ratio changed', () => {
    const basis = unprocessed('a');
    const draft = draftOf([basis]);
    const ratio = draftRatio(draft);

    expect(setPrepared(draftOf([]), basis, ratio, prepared('a'))).toBeNull();
    expect(setPrepared(draftOf([unprocessed('a', { crop: CENTERED })]), basis, ratio, prepared('a'))).toBeNull();
    expect(setPrepared(draftOf([unprocessed('a', { filter: FILTER })]), basis, ratio, prepared('a'))).toBeNull();
    expect(setPrepared(draftOf([basis], '1:1'), basis, ratio, prepared('a'))).toBeNull();
    expect(setPrepared(draftOf([photo('a')]), basis, ratio, prepared('x'))).toBeNull();
  });
});
