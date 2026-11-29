import { CENTERED, type Crop } from '@/lib/photo-crop';
import type { FilterChoice } from '@/lib/photo-filters';
import type { PreparedVideo } from '@/lib/prepare-video';
import { ratioChoices, resolveRatio, type RatioChoice } from '@/lib/media-ratio';
import type { PreparedMedia } from '@/lib/upload-media';
import type { PhotoSource, PreparedPhoto } from '@/lib/upload-photos';

/** 작성 화면의 사진. `prepared`가 null이면 올리기 전에 처리해야 한다. */
export interface PhotoDraft {
  kind: 'photo';
  id: string;
  source: PhotoSource;
  crop: Crop;
  filter: FilterChoice | null;
  prepared: PreparedPhoto | null;
}

/** 아직 준비 중인 영상. 비율 계산에만 크기를 쓴다. 고를 때 크기이며 expo-image-picker가 회전을 반영해 준다. */
export interface PendingVideo {
  kind: 'pending-video';
  id: string;
  width: number;
  height: number;
}

export interface VideoDraft {
  kind: 'video';
  id: string;
  video: PreparedVideo;
}

export type MediaDraft = PhotoDraft | PendingVideo | VideoDraft;

export interface PostDraft {
  items: MediaDraft[];
  ratio: RatioChoice;
}

/** `cropsReset`이 true면 화면이 "비율이 바뀌어 자르기를 처음으로 돌렸어요" 같은 안내를 띄운다. */
export interface DraftChange {
  draft: PostDraft;
  cropsReset: boolean;
}

function sizeOf(item: MediaDraft | undefined): { width: number; height: number } | undefined {
  if (!item) {
    return undefined;
  }
  if (item.kind === 'photo') {
    return item.source;
  }
  if (item.kind === 'video') {
    return item.video;
  }
  return item;
}

/** "원본" 비율을 계산할 첫 항목 크기. */
export function firstSize(draft: PostDraft): { width: number; height: number } | undefined {
  return sizeOf(draft.items[0]);
}

/** 피드 카드에 쓸 비율값. 첫 장이 없으면 1. */
export function draftRatio(draft: PostDraft): number {
  return resolveRatio(draft.ratio, sizeOf(draft.items[0]));
}

export function firstIsVideo(draft: PostDraft): boolean {
  const first = draft.items[0];
  return first !== undefined && first.kind !== 'photo';
}

const RATIO_TOLERANCE = 0.01;

/**
 * 원본 비율값이 같은지. 압축한 영상은 긴 변을 줄이며 짝수로 맞추므로(예: 1998×1080 → 1280×692)
 * 고를 때 크기와 비율이 조금 어긋난다. 그 정도로 자르기를 지우지 않는다.
 */
export function sameRatio(a: number, b: number): boolean {
  return Math.abs(a - b) < RATIO_TOLERANCE;
}

function resetCrops(items: MediaDraft[]): MediaDraft[] {
  return items.map((item) => (item.kind === 'photo' ? { ...item, crop: CENTERED, prepared: null } : item));
}

/**
 * 첫 장이 바뀐 뒤의 규칙. 첫 항목이 영상이면 비율을 원본으로 돌리고, 원본 비율값이
 * 이전과 달라졌으면 모든 사진의 자르기와 처리 결과를 비운다. 1:1·4:5에서는 유지한다.
 */
function applyFirstItemRule(before: PostDraft, items: MediaDraft[]): DraftChange {
  let next: PostDraft = { items, ratio: before.ratio };
  let forced = false;
  if (firstIsVideo(next) && next.ratio !== 'original') {
    next = { ...next, ratio: 'original' };
    forced = true;
  }
  if (next.ratio === 'original' && (forced || !sameRatio(draftRatio(next), draftRatio(before)))) {
    return { draft: { ...next, items: resetCrops(next.items) }, cropsReset: true };
  }
  return { draft: next, cropsReset: false };
}

/** 고른 것을 줄 끝에 넣는다. 첫 장이 영상이 되면 비율을 원본으로 돌린다(빈 줄에 넣을 때만 생김). */
export function addItem(draft: PostDraft, item: MediaDraft): PostDraft {
  const next: PostDraft = { items: [...draft.items, item], ratio: draft.ratio };
  return firstIsVideo(next) && next.ratio !== 'original' ? { ...next, ratio: 'original' } : next;
}

export function removeItem(draft: PostDraft, id: string): DraftChange {
  return applyFirstItemRule(
    draft,
    draft.items.filter((item) => item.id !== id),
  );
}

/** 준비가 끝난 영상으로 대기 영상을 바꾼다. 크기가 다르면 첫 장 규칙이 적용된다. */
export function resolveVideo(draft: PostDraft, id: string, video: PreparedVideo): DraftChange {
  return applyFirstItemRule(
    draft,
    draft.items.map((item): MediaDraft => (item.id === id ? { kind: 'video', id, video } : item)),
  );
}

/** 준비에 실패한 영상을 뺀다. */
export function dropVideo(draft: PostDraft, id: string): DraftChange {
  return removeItem(draft, id);
}

/** 비율을 바꾸면 모든 사진의 자르기를 처음으로 돌린다(필터는 유지). 고를 수 없는 비율이면 그대로 돌려준다. */
export function setRatio(draft: PostDraft, ratio: RatioChoice): PostDraft {
  if (!ratioChoices(firstIsVideo(draft)).includes(ratio)) {
    return draft;
  }
  return { items: resetCrops(draft.items), ratio };
}

function sameCrop(a: Crop, b: Crop): boolean {
  return a.centerX === b.centerX && a.centerY === b.centerY && a.zoom === b.zoom;
}

function sameFilter(a: FilterChoice | null, b: FilterChoice | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.id === b.id && a.strength === b.strength;
}

/**
 * 편집 화면이 돌려준 사진(id로 반영, 그 사이 지워진 사진은 무시)과 비율을 합친다.
 * 자르기·필터가 바뀐 사진만 `prepared`를 비운다. 비율이 바뀌었으면 처리 결과가 모두 낡았으니 전부 비운다.
 * 편집 중 첫 장이 영상이 되어 고를 수 없는 비율이면 'original'로 대신한다.
 * `editorRatioValue`는 편집 화면이 보여 준 비율값(`resolveRatio` 결과)이다. 넘기면 그 사이 첫 장이
 * 바뀌어 원본 비율값이 달라졌는지 비교해 첫 장 규칙(자르기 초기화)을 적용한다.
 */
export function applyEditorResult(
  draft: PostDraft,
  photos: PhotoDraft[],
  ratio: RatioChoice,
  editorRatioValue?: number,
): DraftChange {
  const allowed = ratioChoices(firstIsVideo(draft)).includes(ratio);
  const nextRatio: RatioChoice = allowed ? ratio : 'original';
  const ratioChanged = nextRatio !== draft.ratio;
  const edited = new Map(photos.map((photo) => [photo.id, photo]));

  const items = draft.items.map((item): MediaDraft => {
    const from = item.kind === 'photo' ? edited.get(item.id) : undefined;
    if (item.kind !== 'photo' || !from) {
      return item;
    }
    const changed = !sameCrop(item.crop, from.crop) || !sameFilter(item.filter, from.filter);
    return {
      ...item,
      crop: from.crop,
      filter: from.filter,
      prepared: changed || ratioChanged ? null : item.prepared,
    };
  });

  const result: PostDraft = { items, ratio: nextRatio };
  const stale =
    !allowed || (nextRatio === 'original' && editorRatioValue !== undefined && !sameRatio(draftRatio(result), editorRatioValue));
  if (stale) {
    return { draft: { ...result, items: resetCrops(items) }, cropsReset: true };
  }
  return { draft: result, cropsReset: false };
}

/**
 * 처리 결과를 넣는다. 처리를 시작한 뒤 그 사진이 빠졌거나 자르기·필터·비율이 바뀌었으면
 * 결과가 낡았으니 null을 돌려준다(부른 쪽이 결과 파일을 지운다).
 */
export function setPrepared(
  draft: PostDraft,
  basis: PhotoDraft,
  ratioValue: number,
  prepared: PreparedPhoto,
): PostDraft | null {
  const current = draft.items.find((item) => item.id === basis.id);
  if (
    current?.kind !== 'photo' ||
    current.prepared !== null ||
    !sameCrop(current.crop, basis.crop) ||
    !sameFilter(current.filter, basis.filter) ||
    !sameRatio(draftRatio(draft), ratioValue)
  ) {
    return null;
  }
  return {
    ...draft,
    items: draft.items.map((item) => (item.id === basis.id ? { ...current, prepared } : item)),
  };
}

/** 올리기 전에 처리해야 하는 사진. */
export function needsProcessing(draft: PostDraft): PhotoDraft[] {
  return draft.items.filter((item): item is PhotoDraft => item.kind === 'photo' && item.prepared === null);
}

/** 올릴 미디어를 순서대로. 처리 안 된 사진이나 대기 영상이 있으면 null. */
export function toPreparedMedia(draft: PostDraft): PreparedMedia[] | null {
  const media: PreparedMedia[] = [];
  for (const item of draft.items) {
    if (item.kind === 'photo') {
      if (!item.prepared) {
        return null;
      }
      media.push(item.prepared);
    } else if (item.kind === 'video') {
      media.push(item.video);
    } else {
      return null;
    }
  }
  return media;
}
