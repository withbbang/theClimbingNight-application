import { useEffect, useRef, useState } from 'react';

import { deleteAsync } from 'expo-file-system/legacy';
import { launchImageLibraryAsync, type ImagePickerAsset } from 'expo-image-picker';

import { Video } from 'react-native-compressor';

import { useBackgrounded } from '@/hooks/use-backgrounded';
import { useLeft } from '@/hooks/use-left';
import { keepWorking } from '@/lib/keep-working';
import { resolveRatio, type RatioChoice } from '@/lib/media-ratio';
import { CENTERED, type Size } from '@/lib/photo-crop';
import {
  addItem,
  applyEditorResult,
  draftRatio,
  dropVideo,
  firstIsVideo,
  firstSize,
  needsProcessing,
  removeItem,
  resolveVideo,
  setPrepared,
  toPreparedMedia,
  type DraftChange,
  type MediaDraft,
  type PhotoDraft,
  type PostDraft,
} from '@/lib/post-draft';
import {
  MAX_VIDEOS,
  VIDEO_PREPARE_FAILED,
  checkVideoAsset,
  discardVideoFiles,
  prepareVideo,
} from '@/lib/prepare-video';
import type { PreparedMedia } from '@/lib/upload-media';
import { PhotoError, loadPhotoDraft, prepareEditedPhoto } from '@/lib/upload-photos';
import { VideoError } from '@/lib/video-error';

/** 한 게시물에 올릴 수 있는 사진·영상 수. */
export const MAX_MEDIA = 10;

export const TOO_MANY_VIDEOS = '영상은 한 게시물에 3개까지 올릴 수 있어요.';
export const INTERRUPTED = '올리기가 중단됐어요. 다시 올려 주세요.';
export const PICK_FAILED = '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.';

/** 고른 것을 준비하거나(미리보기·영상 압축) 사진을 처리하는 동안의 진행. 영상만 비율이 움직인다. */
export interface WorkProgress {
  phase: 'prepare' | 'process';
  /** 1부터. 0이면 고르는 창이 열려 있다. */
  index: number;
  count: number;
  ratio: number;
}

/** 편집 화면을 열 때의 사본. 편집하는 사이 작성 화면이 바뀌어도 편집 화면은 이 값으로 보인다. */
export interface EditorSession {
  photos: PhotoDraft[];
  ratio: RatioChoice;
  firstIsVideo: boolean;
  firstSize: Size | undefined;
  startId: string;
}

const EMPTY: PostDraft = { items: [], ratio: 'original' };

function isVideo(asset: ImagePickerAsset) {
  return asset.type === 'video' || (asset.mimeType?.startsWith('video/') ?? false);
}

/** 앱을 떠나서 멈췄을 수 있는 실패. 3분 초과·크기 초과는 그 문구를 그대로 보인다. */
function mayBeStopped(error: unknown) {
  return !(error instanceof VideoError) || error.message === VIDEO_PREPARE_FAILED;
}

function photosOf(draft: PostDraft) {
  return draft.items.filter((item): item is PhotoDraft => item.kind === 'photo');
}

/** 항목이 들고 있는 임시 파일(미리보기·처리 결과·압축본·포스터). */
function filesOf(items: MediaDraft[]): string[] {
  return items.flatMap((item) => {
    if (item.kind === 'photo') {
      return item.prepared ? [item.source.previewUri, item.prepared.uri] : [item.source.previewUri];
    }
    if (item.kind === 'video') {
      return item.video.posterUri ? [item.video.uri, item.video.posterUri] : [item.video.uri];
    }
    return [];
  });
}

function removeFile(uri: string) {
  void deleteAsync(uri, { idempotent: true }).catch(() => {});
}

function discardFiles(items: MediaDraft[]) {
  filesOf(items).forEach(removeFile);
}

/**
 * 작성 화면의 고르기·준비·편집·처리 흐름. 상태는 `PostDraft` 하나이고 바꾸는 규칙은 `lib/post-draft`가 정한다.
 * 한 번에 하나만 디코딩한다: 사진 처리는 영상 압축이 끝난 뒤에 한다.
 * `onChange`는 고른 것이 바뀔 때마다 부른다(지난 올리기 오류를 지운다).
 */
export function usePostDraft(onChange: () => void) {
  const left = useLeft();
  const backgrounded = useBackgrounded();
  const [draft, setDraft] = useState<PostDraft>(EMPTY);
  const [work, setWork] = useState<WorkProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // 첫 장이 바뀌어 자르기를 처음으로 돌렸다. 다음 고르기·빼기·편집 때 지운다.
  const [notice, setNotice] = useState(false);
  const [editor, setEditor] = useState<EditorSession | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  // 비동기 흐름이 늘 최신 상태를 읽도록 렌더와 따로 든다.
  const current = useRef<PostDraft>(EMPTY);
  // 화면을 떠날 때 쓴다. 압축 중인 영상을 멈춘다.
  const cancelId = useRef<string | null>(null);
  const sending = useRef(false);
  const preparing = useRef(false);
  const processWanted = useRef(false);
  const submitting = useRef(false);
  const ids = useRef(0);

  useEffect(
    () => () => {
      if (cancelId.current) {
        Video.cancelCompression(cancelId.current);
      }
      // 올리는 중이면 끝난 뒤 submit이 지운다.
      if (!sending.current) {
        discardFiles(current.current.items);
      }
    },
    [],
  );

  /** 새 상태를 반영하고, 더는 들고 있지 않은 임시 파일을 지운다. */
  function commit(next: PostDraft) {
    const kept = new Set(filesOf(next.items));
    for (const uri of filesOf(current.current.items)) {
      if (!kept.has(uri)) {
        removeFile(uri);
      }
    }
    current.current = next;
    setDraft(next);
    onChange();
  }

  function apply(change: DraftChange) {
    commit(change.draft);
    if (change.cropsReset && photosOf(change.draft).length > 0) {
      setNotice(true);
    }
  }

  function nextId() {
    ids.current += 1;
    return `media-${ids.current}`;
  }

  async function compress(asset: ImagePickerAsset, step: Omit<WorkProgress, 'ratio'>) {
    await checkVideoAsset(asset);
    if (left.current) {
      // 길이를 확인하는 사이 화면을 떠났다. 압축과 화면 켜 두기를 시작하지 않는다.
      throw new Error('left');
    }
    const release = keepWorking('prepare-video', { background: true });
    try {
      return await prepareVideo(
        asset,
        (ratio) => {
          if (!left.current) {
            setWork({ ...step, ratio });
          }
        },
        (id) => {
          if (left.current) {
            // 취소 id를 받기 전에 떠났으면 정리 효과가 취소하지 못했다. 여기서 멈춘다.
            Video.cancelCompression(id);
            return;
          }
          cancelId.current = id;
        },
      );
    } finally {
      cancelId.current = null;
      release();
    }
  }

  function openAt(id: string) {
    const now = current.current;
    setEditor({
      photos: photosOf(now),
      ratio: now.ratio,
      firstIsVideo: firstIsVideo(now),
      firstSize: firstSize(now),
      startId: id,
    });
    setEditorVisible(true);
    setNotice(false);
  }

  /** 고르고 준비한다. 사진은 미리보기를 만들고 영상은 자리를 잡은 뒤 고른 순서대로 줄인다. 보여 줄 문구를 돌려준다. */
  async function pickAndPrepare(): Promise<string | null> {
    const before = current.current;
    const remaining = MAX_MEDIA - before.items.length;
    let videos = before.items.filter((item) => item.kind !== 'photo').length;
    const result = await launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      orderedSelection: true,
      // 다시 줄여 저장하므로 고를 때는 압축하지 않는다.
      quality: 1,
    }).catch(() => null);
    if (!result) {
      return PICK_FAILED;
    }
    if (result.canceled) {
      return null;
    }
    // 영상은 고른 순서대로 앞에서부터 3개까지만 받는다.
    const picked = result.assets.slice(0, remaining);
    const assets = picked.filter((asset) => {
      if (!isVideo(asset)) {
        return true;
      }
      videos += 1;
      return videos <= MAX_VIDEOS;
    });
    let message = assets.length < picked.length ? TOO_MANY_VIDEOS : null;
    backgrounded.current = false;
    const count = assets.length;
    let done = 0;

    // 사진은 미리보기 판을 만들고, 영상은 고른 자리에 대기 항목으로 먼저 넣는다.
    const jobs: { id: string; asset: ImagePickerAsset }[] = [];
    let firstNew: string | null = null;
    for (const asset of assets) {
      if (left.current) {
        return null;
      }
      if (isVideo(asset)) {
        const id = nextId();
        commit(
          addItem(current.current, {
            kind: 'pending-video',
            id,
            width: asset.width,
            height: asset.height,
          }),
        );
        jobs.push({ id, asset });
        continue;
      }
      setWork({ phase: 'prepare', index: done + 1, count, ratio: 0 });
      try {
        const source = await loadPhotoDraft(asset);
        if (left.current) {
          removeFile(source.previewUri);
          return null;
        }
        const id = nextId();
        commit(
          addItem(current.current, {
            kind: 'photo',
            id,
            source,
            crop: CENTERED,
            filter: null,
            prepared: null,
          }),
        );
        firstNew ??= id;
      } catch (error) {
        if (left.current) {
          return null;
        }
        if (backgrounded.current) {
          // 앱을 떠나서 멈췄을 수 있다. 남은 것도 다시 고르게 한다(대기 영상은 `pick`이 뺀다).
          return INTERRUPTED;
        }
        // 불러오지 못한 사진만 빼고 계속한다.
        message ??= error instanceof PhotoError ? error.message : PICK_FAILED;
      }
      done += 1;
    }
    if (firstNew) {
      // 영상은 편집 화면 아래에서 계속 줄인다.
      openAt(firstNew);
    }

    for (const [i, job] of jobs.entries()) {
      if (left.current) {
        return null;
      }
      const step = { phase: 'prepare' as const, index: done + 1, count };
      setWork({ ...step, ratio: 0 });
      try {
        const video = await compress(job.asset, step);
        if (left.current) {
          discardVideoFiles(video);
          return null;
        }
        apply(resolveVideo(current.current, job.id, video));
      } catch (error) {
        if (left.current) {
          // 화면을 떠나서 멈춘 것이다. 실패 문구를 보이지 않는다.
          return null;
        }
        apply(dropVideo(current.current, job.id));
        if (backgrounded.current && mayBeStopped(error)) {
          // 앱을 떠나서 멈췄다. 남은 영상도 빼고 다시 고르게 한다.
          for (const rest of jobs.slice(i + 1)) {
            apply(dropVideo(current.current, rest.id));
          }
          return INTERRUPTED;
        }
        message ??= error instanceof VideoError ? error.message : PICK_FAILED;
      }
      done += 1;
    }
    return message;
  }

  /**
   * 처리 안 된 사진을 한 장씩 처리한다. 실패한 사진은 뺀다. 보여 줄 문구를 돌려준다.
   * 앱을 떠나서 멈췄으면 사진(자르기·필터)을 그대로 두고 `INTERRUPTED`를 돌려준다.
   */
  async function processPending(): Promise<string | null> {
    const targets = needsProcessing(current.current);
    if (targets.length === 0) {
      return null;
    }
    backgrounded.current = false;
    const release = keepWorking('process-photos', { background: true });
    try {
      return await processTargets(targets);
    } finally {
      release();
    }
  }

  async function processTargets(targets: PhotoDraft[]): Promise<string | null> {
    let message: string | null = null;
    for (const [i, target] of targets.entries()) {
      if (left.current) {
        return null;
      }
      const basis = photosOf(current.current).find((photo) => photo.id === target.id);
      if (!basis || basis.prepared) {
        continue;
      }
      setWork({ phase: 'process', index: i + 1, count: targets.length, ratio: 0 });
      const ratioValue = draftRatio(current.current);
      try {
        const prepared = await prepareEditedPhoto(
          basis.source,
          ratioValue,
          basis.crop,
          basis.filter,
        );
        if (left.current) {
          // 떠난 뒤에 끝났다. 정리 효과가 모르는 파일이니 여기서 지운다.
          removeFile(prepared.uri);
          return null;
        }
        const next = setPrepared(current.current, basis, ratioValue, prepared);
        if (next) {
          commit(next);
        } else {
          removeFile(prepared.uri);
        }
      } catch (error) {
        if (left.current) {
          return null;
        }
        if (backgrounded.current) {
          // 앱을 떠나서 멈췄을 수 있다. 사진은 그대로 두고 다시 올리게 한다.
          return INTERRUPTED;
        }
        // Skia·디코딩 오류도 그 사진만 빼고 계속한다.
        apply(removeItem(current.current, basis.id));
        message ??= error instanceof PhotoError ? error.message : PICK_FAILED;
      }
    }
    return message;
  }

  async function runProcessing() {
    const result = await processPending();
    if (!left.current) {
      if (result) {
        setMessage(result);
      }
      setWork(null);
    }
  }

  async function pick() {
    // 고르는 창이 열려 있는 동안에도 고르기 칸을 막는다.
    setWork({ phase: 'prepare', index: 0, count: 0, ratio: 0 });
    setMessage(null);
    setNotice(false);
    let result: string | null = null;
    preparing.current = true;
    try {
      result = await pickAndPrepare();
    } catch {
      // 예상 못 한 오류에도 고르기 칸이 잠긴 채로 남지 않게 한다.
      result = PICK_FAILED;
    } finally {
      preparing.current = false;
      if (!left.current) {
        // 중간에 멈췄으면 자리만 잡은 영상이 남는다. 뺄 수도 올릴 수도 없으니 뺀다.
        dropWaiting();
      }
    }
    const wanted = processWanted.current;
    processWanted.current = false;
    // 앱을 떠나서 멈췄으면 이어서 처리하지 않는다. 다음 [완료]나 [올리기] 때 처리한다.
    if (!left.current && wanted && result !== INTERRUPTED) {
      // 준비하는 사이 편집을 마쳤다. 이제 처리한다.
      const processed = await processPending();
      result ??= processed;
    }
    if (!left.current) {
      setMessage(result);
      setWork(null);
    }
  }

  /** 준비가 끝나지 않은 대기 영상을 모두 뺀다. */
  function dropWaiting() {
    const waiting = current.current.items.filter((item) => item.kind === 'pending-video');
    for (const item of waiting) {
      apply(dropVideo(current.current, item.id));
    }
  }

  function remove(id: string) {
    if (work) {
      return;
    }
    setNotice(false);
    apply(removeItem(current.current, id));
  }

  function openEditor(id: string) {
    if (work) {
      return;
    }
    openAt(id);
  }

  function finishEdit(photos: PhotoDraft[], ratio: RatioChoice) {
    if (!editor) {
      return;
    }
    setEditorVisible(false);
    setNotice(false);
    // 편집 화면이 마지막에 보여 준 비율값(안에서 비율을 바꿨으면 바꾼 값)과 지금 첫 장 기준 값을 비교한다.
    apply(applyEditorResult(current.current, photos, ratio, resolveRatio(ratio, editor.firstSize)));
    if (preparing.current) {
      // 영상을 줄이는 중이다. 끝나면 이어서 처리한다.
      processWanted.current = true;
      return;
    }
    void runProcessing();
  }

  function cancelEdit() {
    setEditorVisible(false);
  }

  /** 남은 사진을 처리하고 `send`로 올린다. `send`가 값을 돌려주면 다 올린 것이다. */
  async function submit<T>(send: (media: PreparedMedia[]) => Promise<T | undefined>) {
    // 빠르게 두 번 누르면 다시 그려지기 전에 처리 루프가 둘 생긴다.
    if (submitting.current) {
      return undefined;
    }
    submitting.current = true;
    try {
      return await processAndSend(send);
    } finally {
      submitting.current = false;
    }
  }

  async function processAndSend<T>(send: (media: PreparedMedia[]) => Promise<T | undefined>) {
    if (needsProcessing(current.current).length > 0) {
      setMessage(null);
      const result = await processPending();
      if (left.current) {
        return undefined;
      }
      setWork(null);
      if (result) {
        // 빠진 사진이 있다. 확인하고 다시 올리게 한다.
        setMessage(result);
        return undefined;
      }
    }
    const sent = current.current;
    const media = toPreparedMedia(sent);
    if (!media) {
      return undefined;
    }
    sending.current = true;
    const posted = await send(media);
    sending.current = false;
    if (posted || left.current) {
      // 다 올렸거나 이미 화면을 떠났다. 임시 파일은 더 쓰지 않는다.
      discardFiles(sent.items);
    }
    return posted;
  }

  return {
    draft,
    work,
    message,
    notice,
    editor,
    editorVisible,
    pick,
    remove,
    openEditor,
    finishEdit,
    cancelEdit,
    submit,
  };
}
