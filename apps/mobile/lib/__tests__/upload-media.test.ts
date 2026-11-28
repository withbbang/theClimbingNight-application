import { createUploadTask } from 'expo-file-system/legacy';

import type { PreparedVideo } from '@/lib/prepare-video';
import { uploadMedia } from '@/lib/upload-media';
import type { PreparedPhoto } from '@/lib/upload-photos';
import type { PostUploadResponse } from '@/types/api/post';

jest.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  createUploadTask: jest.fn(),
}));

const create = createUploadTask as jest.Mock;

const photo: PreparedPhoto = {
  kind: 'photo',
  uri: 'file:///cache/p.jpg',
  width: 1,
  height: 1,
  byteSize: 100,
  contentType: 'image/jpeg',
};
const video: PreparedVideo = {
  kind: 'video',
  uri: 'file:///cache/v.mp4',
  width: 720,
  height: 1280,
  byteSize: 900,
  durationMs: 1000,
  posterUri: null,
  contentType: 'video/mp4',
};
const upload = (n: number, ext: string): PostUploadResponse => ({
  mediaId: n,
  url: `https://r2.test/uploads/${n}.${ext}?X-Amz-Signature=secret`,
  headers: { 'Content-Type': ext === 'mp4' ? 'video/mp4' : 'image/jpeg', 'Content-Length': '1' },
  expiresAt: '2026-11-26T03:15:00Z',
});

type Reply = { status: number; sent?: number[] } | 'network';

/** replies 순서대로 업로드 시도마다 진행 콜백을 부르고 응답한다. */
function mockTasks(replies: Reply[]) {
  const calls: { url: string; uri: string; options: Record<string, unknown> }[] = [];
  create.mockReset().mockImplementation((url, uri, options, callback) => {
    const reply = replies[calls.length] ?? { status: 200 };
    calls.push({ url, uri, options });
    return {
      uploadAsync: async () => {
        if (reply === 'network') {
          throw new Error('Network request failed');
        }
        for (const sent of reply.sent ?? []) {
          callback({ totalBytesSent: sent, totalBytesExpectedToSend: 0 });
        }
        return { status: reply.status, headers: {}, mimeType: null, body: '' };
      },
    };
  });
  return calls;
}

const VIDEO_FAILED = '영상을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
const PHOTO_FAILED = '사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.';

describe('uploadMedia', () => {
  it('puts each file from disk with PUT, binary content and the signed headers', async () => {
    // given
    const calls = mockTasks([]);

    // when
    await uploadMedia([upload(1, 'jpg'), upload(2, 'mp4')], [photo, video], () => {});

    // then
    expect(calls.map((c) => [c.url, c.uri])).toEqual([
      [upload(1, 'jpg').url, photo.uri],
      [upload(2, 'mp4').url, video.uri],
    ]);
    expect(calls[1].options).toEqual({
      httpMethod: 'PUT',
      uploadType: 0,
      // iOS 기본값(BACKGROUND) 세션은 SDK 58에서 앱을 죽인다.
      sessionType: 1,
      headers: upload(2, 'mp4').headers,
    });
  });

  it('reports progress by total bytes and the file being uploaded', async () => {
    // given
    mockTasks([{ status: 200, sent: [50, 100] }, { status: 200, sent: [450, 900] }]);
    const onProgress = jest.fn();

    // when
    await uploadMedia([upload(1, 'jpg'), upload(2, 'mp4')], [photo, video], onProgress);

    // then: 합계 1000바이트. 파일 시작·끝은 fromBytes false.
    const p = (sentBytes: number, fileIndex: number, fromBytes: boolean) => ({
      sentBytes,
      totalBytes: 1000,
      fileIndex,
      fileCount: 2,
      fromBytes,
    });
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      p(0, 1, false),
      p(50, 1, true),
      p(100, 1, true),
      p(100, 1, false),
      p(100, 2, false),
      p(550, 2, true),
      p(1000, 2, true),
      p(1000, 2, false),
    ]);
  });

  it('marks no progress as from bytes when the native side never reports bytes', async () => {
    // given
    mockTasks([{ status: 200 }, { status: 200 }]);
    const onProgress = jest.fn();

    // when
    await uploadMedia([upload(1, 'jpg'), upload(2, 'mp4')], [photo, video], onProgress);

    // then
    expect(onProgress.mock.calls.every(([progress]) => !progress.fromBytes)).toBe(true);
    expect(onProgress.mock.calls.at(-1)?.[0]).toMatchObject({ sentBytes: 1000, fileIndex: 2 });
  });

  it('retries a failed file once and keeps the other files bytes on retry', async () => {
    // given: 둘째 파일이 중간에 네트워크 오류, 다시 하면 된다.
    const calls = mockTasks([{ status: 200 }, 'network', { status: 200, sent: [900] }]);
    const onProgress = jest.fn();

    // when
    await uploadMedia([upload(1, 'jpg'), upload(2, 'mp4')], [photo, video], onProgress);

    // then
    const sent = onProgress.mock.calls.map(([progress]) => progress.sentBytes);
    expect(calls).toHaveLength(3);
    expect(sent).toContain(100);
    expect(sent.at(-1)).toBe(1000);
    expect(Math.min(...sent.slice(1))).toBe(100);
  });

  it('treats a 403 response as a failure and retries', async () => {
    const calls = mockTasks([{ status: 403 }, { status: 200 }]);
    await uploadMedia([upload(2, 'mp4')], [video], () => {});
    expect(calls).toHaveLength(2);
  });

  it('throws the video message after two failures of a video', async () => {
    const calls = mockTasks([{ status: 403 }, { status: 500 }]);
    const result = uploadMedia([upload(2, 'mp4')], [video], () => {});
    await expect(result).rejects.toThrow(VIDEO_FAILED);
    expect(calls).toHaveLength(2);
  });

  it('throws the photo message after two failures of a photo', async () => {
    mockTasks(['network', 'network']);
    const result = uploadMedia([upload(1, 'jpg')], [photo], () => {});
    await expect(result).rejects.toThrow(PHOTO_FAILED);
    await expect(result).rejects.not.toThrow('secret');
  });
});
