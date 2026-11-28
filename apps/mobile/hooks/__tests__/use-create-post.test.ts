import { createElement, type ReactNode } from 'react';

import { AppState } from 'react-native';

import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Video } from 'react-native-compressor';

import { useCreatePost } from '@/hooks/use-create-post';
import { ApiError } from '@/lib/api-error';
import { createDraft, publishPost } from '@/lib/post-api';
import type { PreparedVideo } from '@/lib/prepare-video';
import { uploadMedia } from '@/lib/upload-media';
import type { PreparedPhoto } from '@/lib/upload-photos';
import { post } from '@/test-utils/posts';

jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/post-api', () => ({ createDraft: jest.fn(), publishPost: jest.fn() }));
jest.mock('@/lib/upload-media', () => ({ uploadMedia: jest.fn() }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));
jest.mock('react-native-compressor', () => ({
  Video: {
    activateBackgroundTask: jest.fn(() => Promise.resolve(1)),
    deactivateBackgroundTask: jest.fn(() => Promise.resolve()),
  },
}));

const draft = {
  postId: 31,
  uploads: [1, 2].map((n) => ({
    mediaId: n,
    url: `https://r2.test/${n}`,
    headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '3' },
    expiresAt: '2026-11-26T03:15:00Z',
  })),
};

const photos: PreparedPhoto[] = [1, 2].map((n) => ({
  kind: 'photo' as const,
  uri: `file:///cache/${n}.jpg`,
  width: 2048,
  height: 1536 + n,
  byteSize: 1000 + n,
  contentType: 'image/jpeg',
}));

const video: PreparedVideo = {
  kind: 'video',
  uri: 'file:///cache/v.mp4',
  width: 720,
  height: 1280,
  byteSize: 5000,
  durationMs: 161_000,
  posterUri: 'file:///cache/v.jpg',
  contentType: 'video/mp4',
};

let client: QueryClient;
afterEach(() => client.clear());

async function setup() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const hook = await renderHook(() => useCreatePost(), { wrapper });
  return { ...hook, invalidate };
}

beforeEach(() => {
  jest.mocked(createDraft).mockReset().mockResolvedValue(draft);
  jest
    .mocked(publishPost)
    .mockReset()
    .mockResolvedValue(post({ id: 31, status: 'PENDING' }));
  jest.mocked(uploadMedia).mockReset();
  jest.mocked(activateKeepAwakeAsync).mockClear();
  jest.mocked(deactivateKeepAwake).mockClear();
  jest.mocked(Video.activateBackgroundTask).mockClear();
  jest.mocked(Video.deactivateBackgroundTask).mockClear();
});

it('publishes after every upload succeeds', async () => {
  // given
  const order: string[] = [];
  jest.mocked(uploadMedia).mockImplementation(async (_uploads, _photos, onProgress) => {
    order.push('upload');
    onProgress({ sentBytes: 1001, totalBytes: 2003, fileIndex: 1, fileCount: 2, fromBytes: false });
    onProgress({ sentBytes: 2003, totalBytes: 2003, fileIndex: 2, fileCount: 2, fromBytes: false });
  });
  jest.mocked(publishPost).mockImplementation(async () => {
    order.push('publish');
    return post({ id: 31, status: 'PENDING' });
  });
  const { result, invalidate } = await setup();

  // when
  await act(async () => {
    await result.current.submit(photos, '오늘 초록 완등');
  });

  // then: 사진의 크기 정보로 초안을 만들고, 모두 올린 뒤에 게시한다.
  expect(createDraft).toHaveBeenCalledWith([
    { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1537 },
    { contentType: 'image/jpeg', byteSize: 1002, width: 2048, height: 1538 },
  ]);
  expect(uploadMedia).toHaveBeenCalledWith(draft.uploads, photos, expect.any(Function));
  expect(order).toEqual(['upload', 'publish']);
  expect(publishPost).toHaveBeenCalledWith(31, '오늘 초록 완등');
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['posts', 'mine', 'in-progress'] });
  expect(result.current.error).toBeNull();
});

it('does not publish when an upload fails', async () => {
  // given
  jest.mocked(uploadMedia).mockRejectedValue(new Error('사진을 올리지 못했어요.'));
  const { result } = await setup();

  // when
  await act(async () => {
    await result.current.submit(photos, '');
  });

  // then
  expect(publishPost).not.toHaveBeenCalled();
  expect(result.current.error?.message).toBe('사진을 올리지 못했어요.');
  expect(result.current.progress).toBeNull();
});

it('sends once when submit is pressed twice in a row', async () => {
  // given
  jest.mocked(uploadMedia).mockResolvedValue();
  const { result } = await setup();

  // when
  await act(async () => {
    await Promise.all([result.current.submit(photos, ''), result.current.submit(photos, '')]);
  });

  // then
  expect(createDraft).toHaveBeenCalledTimes(1);
});

it('shows which file and how many bytes are up while uploading', async () => {
  // given: 첫 파일 바이트 진행률을 받은 뒤 둘째 파일로 넘어가 멈춰 있다.
  let finish = () => {};
  jest.mocked(uploadMedia).mockImplementation(
    (_uploads, _photos, onProgress) =>
      new Promise<void>((resolve) => {
        onProgress({ sentBytes: 900, totalBytes: 2003, fileIndex: 1, fileCount: 2, fromBytes: true });
        onProgress({ sentBytes: 1001, totalBytes: 2003, fileIndex: 2, fileCount: 2, fromBytes: false });
        finish = resolve;
      }),
  );
  const { result } = await setup();

  // when
  let sending: Promise<unknown> = Promise.resolve();
  await act(async () => {
    sending = result.current.submit(photos, '');
  });

  // then
  // then: 파일 경계 값이 와도 바이트 진행률을 받았다는 표시는 남는다.
  expect(result.current.progress).toEqual({
    phase: 'upload',
    sentBytes: 1001,
    totalBytes: 2003,
    fileIndex: 2,
    fileCount: 2,
    hasByteProgress: true,
  });
  await act(async () => {
    finish();
    await sending;
  });
  expect(result.current.progress).toBeNull();
});

it('sends the video length with the video spec', async () => {
  // given
  jest.mocked(uploadMedia).mockResolvedValue();
  const { result } = await setup();

  // when
  await act(async () => {
    await result.current.submit([photos[0], video], '');
  });

  // then: 고른 순서대로, 영상에는 길이를 붙인다.
  expect(createDraft).toHaveBeenCalledWith([
    { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1537 },
    { contentType: 'video/mp4', byteSize: 5000, width: 720, height: 1280, durationMs: 161_000 },
  ]);
});

it('keeps the screen awake and asks iOS for extra time while a video goes up', async () => {
  // given
  let finish = () => {};
  jest.mocked(uploadMedia).mockImplementation(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  const { result } = await setup();

  // when
  let sending: Promise<unknown> = Promise.resolve();
  await act(async () => {
    sending = result.current.submit([video], '');
  });

  // then
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  expect(Video.activateBackgroundTask).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).not.toHaveBeenCalled();

  // when
  await act(async () => {
    finish();
    await sending;
  });

  // then: 같은 태그로 끈다.
  expect(deactivateKeepAwake).toHaveBeenCalledWith(
    jest.mocked(activateKeepAwakeAsync).mock.calls[0][0],
  );
  expect(Video.deactivateBackgroundTask).toHaveBeenCalledTimes(1);
});

it('releases the screen when the upload fails', async () => {
  // given
  jest.mocked(uploadMedia).mockRejectedValue(new Error('x'));
  const { result } = await setup();

  // when
  await act(async () => {
    await result.current.submit(photos, '');
  });

  // then: 사진만이면 iOS 유예 시간은 쓰지 않는다.
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(Video.activateBackgroundTask).not.toHaveBeenCalled();
});

it('says the upload was interrupted when it fails after the app went to the background', async () => {
  // given
  const listen = jest.mocked(AppState.addEventListener);
  listen.mockClear();
  let fail = () => {};
  jest.mocked(uploadMedia).mockImplementation(
    () => new Promise<void>((_resolve, reject) => (fail = () => reject(new Error('x')))),
  );
  const { result } = await setup();
  let sending: Promise<unknown> = Promise.resolve();
  await act(async () => {
    sending = result.current.submit([video], '');
  });

  // when: 앱을 떠났다 돌아오니 실패해 있다.
  await act(async () => {
    listen.mock.calls.forEach(([type, on]) => type === 'change' && on('background'));
    listen.mock.calls.forEach(([type, on]) => type === 'change' && on('active'));
    fail();
    await sending;
  });

  // then
  expect(result.current.interrupted).toBe(true);
  expect(publishPost).not.toHaveBeenCalled();
});

it('shows the server error, not an interruption, when the draft is refused after leaving the app', async () => {
  // given
  const listen = jest.mocked(AppState.addEventListener);
  listen.mockClear();
  let refuse = () => {};
  jest.mocked(createDraft).mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        refuse = () =>
          reject(
            new ApiError(
              'POST_VIDEO_DAILY_LIMIT',
              '오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요.',
              429,
            ),
          );
      }),
  );
  const { result } = await setup();
  let sending: Promise<unknown> = Promise.resolve();
  await act(async () => {
    sending = result.current.submit([video], '');
  });

  // when
  await act(async () => {
    listen.mock.calls.forEach(([type, on]) => type === 'change' && on('background'));
    listen.mock.calls.forEach(([type, on]) => type === 'change' && on('active'));
    refuse();
    await sending;
  });

  // then
  expect(result.current.interrupted).toBe(false);
  expect(result.current.error?.message).toBe('오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요.');
});

it('does not call a plain failure an interruption', async () => {
  // given
  jest.mocked(uploadMedia).mockRejectedValue(new Error('x'));
  const { result } = await setup();

  // when
  await act(async () => {
    await result.current.submit([video], '');
  });

  // then
  expect(result.current.error).not.toBeNull();
  expect(result.current.interrupted).toBe(false);
});
