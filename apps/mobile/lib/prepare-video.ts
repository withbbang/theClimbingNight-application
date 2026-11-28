/**
 * 고른 영상의 길이를 확인하고, 앱에서 줄여(H.264, 긴 변 1280px, 3.5Mbps) 올릴 파일을 만든다.
 *
 * 압축기는 회전을 픽셀에 반영해 저장하므로(회전 행렬 없음) 가로·세로는 압축한 파일에서 읽는다.
 * `getVideoMetaData`의 duration은 초 단위, width·height는 회전 전 값이다.
 */
import { deleteAsync } from 'expo-file-system/legacy';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Video, createVideoThumbnail, getVideoMetaData } from 'react-native-compressor';

import { VideoError } from '@/lib/video-error';

/** 길이 상한(3분 + 반올림 오차 0.5초). */
export const MAX_VIDEO_DURATION_MS = 180_500;
/** API가 받는 영상 한 개의 최대 크기(150MB). */
export const MAX_VIDEO_BYTES = 157_286_400;
/** 게시물 하나에 올릴 수 있는 영상 수. */
export const MAX_VIDEOS = 3;

export interface PreparedVideo {
  kind: 'video';
  uri: string;
  width: number;
  height: number;
  /** PUT으로 보내는 파일의 실제 크기. */
  byteSize: number;
  durationMs: number;
  /** 첫 화면 이미지. 만들지 못하면 null(작성 화면이 대체 표시를 쓴다). */
  posterUri: string | null;
  contentType: 'video/mp4';
}

export { VideoError };

export const VIDEO_TOO_LONG = '3분 이하 영상만 올릴 수 있어요. 갤러리에서 잘라서 다시 골라 주세요.';
export const VIDEO_PREPARE_FAILED = '영상을 준비하지 못했어요. 다른 영상을 골라 주세요.';
export const VIDEO_TOO_BIG = '영상이 너무 커서 올릴 수 없어요. 더 짧게 잘라서 골라 주세요.';

/** 초 단위 실수를 ms로. 부동소수 오차로 한도 값이 넘어 보이지 않게 한다. */
function secondsToMs(seconds: number): number {
  return Math.ceil(seconds * 1000 - 1e-6);
}

/** 압축 전에 길이를 확인한다. 3분을 넘으면 VideoError. 길이(ms)를 돌려준다. */
export async function checkVideoAsset(asset: ImagePickerAsset): Promise<number> {
  let durationMs: number;
  if (typeof asset.duration === 'number') {
    durationMs = Math.ceil(asset.duration);
  } else {
    try {
      durationMs = secondsToMs((await getVideoMetaData(asset.uri)).duration);
    } catch {
      throw new VideoError(VIDEO_PREPARE_FAILED);
    }
  }
  if (!(durationMs > 0)) {
    throw new VideoError(VIDEO_PREPARE_FAILED);
  }
  if (durationMs > MAX_VIDEO_DURATION_MS) {
    throw new VideoError(VIDEO_TOO_LONG);
  }
  return durationMs;
}

/** 압축하고 크기를 확인한다. `onCancelId`로 받은 id를 `cancelCompression`에 넘기면 멈춘다. */
export async function prepareVideo(
  asset: ImagePickerAsset,
  onProgress: (ratio: number) => void,
  onCancelId: (id: string) => void,
): Promise<PreparedVideo> {
  let uri: string;
  try {
    const output = await Video.compress(
      asset.uri,
      {
        compressionMethod: 'manual',
        maxSize: 1280,
        bitrate: 3_500_000,
        preserveMetadata: false,
        getCancellationId: onCancelId,
      },
      onProgress,
    );
    uri = toFileUri(output);
  } catch {
    throw new VideoError(VIDEO_PREPARE_FAILED);
  }
  try {
    return await finish(uri);
  } catch (error) {
    // 압축한 파일은 쓰지 않으니 바로 지운다.
    removeFile(uri);
    throw error;
  }
}

/** 압축한 파일을 확인하고 포스터를 만든다. */
async function finish(uri: string): Promise<PreparedVideo> {
  let meta: Awaited<ReturnType<typeof getVideoMetaData>>;
  try {
    meta = await getVideoMetaData(uri);
  } catch {
    throw new VideoError(VIDEO_PREPARE_FAILED);
  }
  if (!(meta.size > 0) || !(meta.width > 0) || !(meta.height > 0)) {
    throw new VideoError(VIDEO_PREPARE_FAILED);
  }
  if (meta.size > MAX_VIDEO_BYTES) {
    throw new VideoError(VIDEO_TOO_BIG);
  }
  const durationMs = secondsToMs(meta.duration);
  if (!(durationMs > 0)) {
    throw new VideoError(VIDEO_PREPARE_FAILED);
  }
  // 압축기가 잘라 내지는 않지만, 고른 시점의 길이와 압축본의 길이가 어긋나는 경우를 막는다.
  if (durationMs > MAX_VIDEO_DURATION_MS) {
    throw new VideoError(VIDEO_TOO_LONG);
  }

  let posterUri: string | null = null;
  try {
    posterUri = toFileUri((await createVideoThumbnail(uri)).path);
  } catch {
    // 포스터가 없어도 올릴 수 있다.
  }
  return {
    kind: 'video',
    uri,
    width: meta.width,
    height: meta.height,
    byteSize: meta.size,
    durationMs,
    posterUri,
    contentType: 'video/mp4',
  };
}

/** iOS 썸네일은 `file://` 없는 경로로 온다. 파일 API·이미지는 URI를 받는다. */
function toFileUri(path: string): string {
  return path.startsWith('/') ? `file://${path}` : path;
}

function removeFile(uri: string) {
  void deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** 띠에서 뺐거나, 화면을 떠났거나, 다 올린 영상의 임시 파일(압축본·포스터)을 지운다. */
export function discardVideoFiles(video: PreparedVideo) {
  removeFile(video.uri);
  if (video.posterUri) {
    removeFile(video.posterUri);
  }
}
