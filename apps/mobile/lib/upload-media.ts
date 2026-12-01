/**
 * 준비한 사진·영상을 API가 발급한 presigned URL로 R2에 직접 PUT한다.
 *
 * 파일을 메모리에 올리지 않고 디스크에서 바로 보낸다(`createUploadTask`).
 * presigned URL 전체는 비밀값이라 오류 메시지·로그에 넣지 않는다.
 */
import {
  FileSystemSessionType,
  FileSystemUploadType,
  createUploadTask,
} from 'expo-file-system/legacy';

import { PhotoError, type PreparedPhoto } from '@/lib/upload-photos';
import type { PreparedVideo } from '@/lib/prepare-video';
import { VideoError } from '@/lib/video-error';
import type { PostUploadResponse } from '@/types/api/post';

export type PreparedMedia = PreparedPhoto | PreparedVideo;

function failure(media: PreparedMedia): Error {
  return media.kind === 'video'
    ? new VideoError('영상을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.')
    : new PhotoError('사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
}

/** 한 번 시도한다. 네트워크 오류·2xx가 아닌 응답(403 포함)은 던진다. */
export async function putFile(
  upload: { url: string; headers: Record<string, string> },
  media: { uri: string; byteSize: number },
  onSent: (bytes: number) => void,
): Promise<void> {
  const task = createUploadTask(
    upload.url,
    media.uri,
    {
      httpMethod: 'PUT',
      uploadType: FileSystemUploadType.BINARY_CONTENT,
      // 기본값 BACKGROUND는 iOS(expo-file-system 58)에서 백그라운드 세션을 메인 스레드 밖에서 만들다 앱이 죽는다.
      // 앱을 떠나면 멈추는 설계(중단 문구 → 다시 올리기)라 FOREGROUND로 충분하다.
      sessionType: FileSystemSessionType.FOREGROUND,
      headers: upload.headers,
    },
    ({ totalBytesSent }) => onSent(Math.min(totalBytesSent, media.byteSize)),
  );
  const result = await task.uploadAsync();
  if (!result || result.status < 200 || result.status >= 300) {
    // URL은 넣지 않는다.
    throw new Error(`R2 PUT ${result?.status ?? 'none'}`);
  }
}

export interface MediaUploadProgress {
  sentBytes: number;
  totalBytes: number;
  /** 지금 올리는 파일. 1부터. */
  fileIndex: number;
  fileCount: number;
  /** 네이티브가 보낸 바이트 진행률이면 true. 파일 시작·끝·재시도에 맞춰 보내는 값이면 false. */
  fromBytes: boolean;
}

/**
 * 하나씩 순서대로 올린다. 파일마다 실패하면 한 번 더 해 보고, 또 실패하면 멈춘다.
 * 진행률은 전체 바이트 기준이고, 재시도하면 그 파일이 보낸 만큼만 0으로 돌아간다.
 */
export async function uploadMedia(
  uploads: PostUploadResponse[],
  media: PreparedMedia[],
  onProgress: (progress: MediaUploadProgress) => void,
): Promise<void> {
  if (uploads.length !== media.length) {
    throw media[0] ? failure(media[0]) : new PhotoError('사진을 올리지 못했어요.');
  }
  const total = media.reduce((sum, item) => sum + item.byteSize, 0);
  let done = 0;
  const fileCount = media.length;
  for (let i = 0; i < fileCount; i += 1) {
    const report = (sent: number, fromBytes: boolean) =>
      onProgress({ sentBytes: done + sent, totalBytes: total, fileIndex: i + 1, fileCount, fromBytes });
    const onSent = (sent: number) => report(sent, true);
    report(0, false);
    try {
      try {
        await putFile(uploads[i], media[i], onSent);
      } catch {
        report(0, false);
        await putFile(uploads[i], media[i], onSent);
      }
    } catch {
      throw failure(media[i]);
    }
    done += media[i].byteSize;
    report(0, false);
  }
}
