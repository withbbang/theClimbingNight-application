import { AppState } from 'react-native';

import { deleteAsync } from 'expo-file-system/legacy';
import { launchImageLibraryAsync, type ImagePickerAsset } from 'expo-image-picker';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { act, screen } from 'expo-router/testing-library';

import { Video } from 'react-native-compressor';

import { checkVideoAsset, prepareVideo, type PreparedVideo } from '@/lib/prepare-video';
import { uploadMedia } from '@/lib/upload-media';
import { PhotoError, preparePhoto } from '@/lib/upload-photos';
import { VideoError } from '@/lib/video-error';
import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { post } from '@/test-utils/posts';
import { button, press, type } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/upload-photos', () => ({
  ...jest.requireActual('@/lib/upload-photos'),
  preparePhoto: jest.fn(),
}));
jest.mock('@/lib/upload-media', () => ({ uploadMedia: jest.fn() }));
jest.mock('@/lib/prepare-video', () => ({
  ...jest.requireActual('@/lib/prepare-video'),
  checkVideoAsset: jest.fn(),
  prepareVideo: jest.fn(),
}));

const LIMIT_MESSAGE = '본문은 2,200자까지 쓸 수 있어요.';
const CREATE = 'POST /posts';
const PUBLISH = 'POST /posts/31/publish';
const draft = {
  postId: 31,
  uploads: [
    {
      mediaId: 1,
      url: 'https://r2.test/1',
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '1001' },
      expiresAt: '2026-11-24T03:15:00Z',
    },
  ],
};

function pickReturns(count: number) {
  const assets: ImagePickerAsset[] = Array.from({ length: count }, (_, i) => ({
    uri: `file:///picked/${i + 1}.heic`,
    width: 4032,
    height: 3024,
    type: 'image',
  }));
  jest.mocked(launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets });
}

/** 'p'는 사진, 'v'는 영상(2분 41초). 고른 순서대로. */
function pickMedia(kinds: string) {
  const assets: ImagePickerAsset[] = [...kinds].map((kind, i) =>
    kind === 'v'
      ? {
          uri: `file:///picked/${i + 1}.mov`,
          width: 1080,
          height: 1920,
          type: 'video',
          duration: 161_000,
        }
      : { uri: `file:///picked/${i + 1}.heic`, width: 4032, height: 3024, type: 'image' },
  );
  jest.mocked(launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets });
}

function preparedVideo(asset: ImagePickerAsset): PreparedVideo {
  return {
    kind: 'video',
    uri: asset.uri.replace('/picked/', '/cache/').replace('.mov', '.mp4'),
    width: 720,
    height: 1280,
    byteSize: 5000,
    durationMs: 161_000,
    posterUri: asset.uri.replace('/picked/', '/cache/').replace('.mov', '.jpg'),
    contentType: 'video/mp4',
  };
}

const appState = () => jest.mocked(AppState.addEventListener);
async function leaveAndReturn() {
  await act(async () => {
    appState().mock.calls.forEach(([type, on]) => type === 'change' && on('background'));
    appState().mock.calls.forEach(([type, on]) => type === 'change' && on('active'));
  });
}

beforeEach(async () => {
  await startAs('USER');
  jest.mocked(launchImageLibraryAsync).mockReset();
  jest.mocked(uploadMedia).mockReset().mockResolvedValue();
  jest.mocked(checkVideoAsset).mockReset().mockResolvedValue(161_000);
  jest
    .mocked(prepareVideo)
    .mockReset()
    .mockImplementation(async (asset, onProgress) => {
      onProgress(1);
      return preparedVideo(asset);
    });
  jest.mocked(deleteAsync).mockClear();
  jest.mocked(activateKeepAwakeAsync).mockClear();
  jest.mocked(deactivateKeepAwake).mockClear();
  jest.mocked(Video.activateBackgroundTask).mockClear();
  jest.mocked(Video.deactivateBackgroundTask).mockClear();
  jest.mocked(Video.cancelCompression).mockClear();
  jest
    .mocked(preparePhoto)
    .mockReset()
    .mockImplementation(async (asset) => ({
      kind: 'photo',
      uri: asset.uri.replace('/picked/', '/cache/').replace('.heic', '.jpg'),
      width: 2048,
      height: 1536,
      byteSize: 1001,
      contentType: 'image/jpeg',
    }));
});

const upload = () => button('올리기');

it('opens the new post screen at /posts/new instead of a post detail', async () => {
  // given
  const server = mockServer({});

  // when
  await renderApp('/posts/new');

  // then: [id] 상세가 "new"를 ID로 받지 않는다.
  expect(screen.getByRole('header', { name: '사진·영상 올리기' })).toBeOnTheScreen();
  expect(screen.queryByText('게시물을 찾을 수 없어요')).toBeNull();
  expect(server.calls.filter((call) => call.path.startsWith('/posts'))).toEqual([]);
});

it('disables 올리기 until a photo is picked', async () => {
  // given
  mockServer({});
  pickReturns(2);
  await renderApp('/posts/new');
  expect(upload()).toBeDisabled();

  // when
  await press('사진·영상 고르기');

  // then: 사진·영상 10개까지 순서대로 고르게 한다.
  expect(launchImageLibraryAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      orderedSelection: true,
    }),
  );
  expect(screen.getByLabelText('1번째 사진')).toBeOnTheScreen();
  expect(screen.getByLabelText('2번째 사진')).toBeOnTheScreen();
  expect(upload()).toBeEnabled();
});

it('shows the count limit message over 2200 characters', async () => {
  // given
  mockServer({});
  pickReturns(1);
  await renderApp('/posts/new');
  await press('사진·영상 고르기');

  // when: 한도 그대로
  await type('본문', '가'.repeat(2200));

  // then
  expect(screen.queryByText(LIMIT_MESSAGE)).toBeNull();
  expect(screen.getByText('2200 / 2200')).toBeOnTheScreen();
  expect(upload()).toBeEnabled();

  // when: 한 글자 넘으면
  await type('본문', '가'.repeat(2201));

  // then
  expect(screen.getByText(LIMIT_MESSAGE)).toBeOnTheScreen();
  expect(upload()).toBeDisabled();
});

it('publishes the picked photos and goes back to the feed', async () => {
  // given
  const server = mockServer({
    [CREATE]: ok(draft),
    [PUBLISH]: ok(post({ id: 31, status: 'PENDING', mine: true })),
    '/posts?size=10': ok({ items: [], nextCursor: null }),
    '/posts/mine/in-progress': ok([post({ id: 31, status: 'PENDING', mine: true })]),
  });
  pickReturns(1);
  await renderApp('/posts/new');
  await press('사진·영상 고르기');
  await type('본문', '  오늘 초록 완등  ');

  // when
  await press('올리기');

  // then
  expect(server.calls.find((call) => `${call.method} ${call.path}` === CREATE)?.body).toEqual({
    media: [{ contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1536 }],
  });
  expect(server.calls.find((call) => `${call.method} ${call.path}` === PUBLISH)?.body).toEqual({
    body: '오늘 초록 완등',
  });
  expect(screen.getByText('사진 정리 중…')).toBeOnTheScreen();
});

it('shows the error and lets me try again when an upload fails', async () => {
  // given
  const server = mockServer({ [CREATE]: ok(draft), [PUBLISH]: ok(post({ id: 31 })) });
  jest
    .mocked(uploadMedia)
    .mockRejectedValueOnce(
      new PhotoError('사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.'),
    );
  pickReturns(1);
  await renderApp('/posts/new');
  await press('사진·영상 고르기');

  // when
  await press('올리기');

  // then
  expect(
    screen.getByText('사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.'),
  ).toBeOnTheScreen();
  expect(server.count(PUBLISH)).toBe(0);

  // when
  await press('다시 시도');

  // then
  expect(server.count(PUBLISH)).toBe(1);
});

it('clears the error when the body changes after a failure', async () => {
  // given
  mockServer({ [CREATE]: ok(draft) });
  jest
    .mocked(uploadMedia)
    .mockRejectedValueOnce(
      new PhotoError('사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.'),
    );
  pickReturns(1);
  await renderApp('/posts/new');
  await press('사진·영상 고르기');
  await press('올리기');
  expect(button('다시 시도')).toBeOnTheScreen();

  // when
  await type('본문', '오늘 초록 완등');

  // then
  expect(
    screen.queryByText('사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.'),
  ).toBeNull();
  expect(upload()).toBeEnabled();
});

it('sends me to the feed instead of retrying when the post may already be up', async () => {
  // given: 게시 응답을 읽지 못했다. 서버는 게시했을 수 있다.
  const server = mockServer({
    [CREATE]: ok(draft),
    [PUBLISH]: { status: 502 },
    '/posts?size=10': ok({ items: [], nextCursor: null }),
    '/posts/mine/in-progress': ok([post({ id: 31, status: 'PENDING', mine: true })]),
  });
  pickReturns(1);
  await renderApp('/posts/new');
  await press('사진·영상 고르기');
  await press('올리기');

  // then: 다시 올리지 않고 피드에서 확인하게 한다. 본문을 고쳐도 그대로다.
  expect(
    screen.getByText('올라갔는지 확인하지 못했어요. 피드에서 먼저 확인해 주세요.'),
  ).toBeOnTheScreen();
  await type('본문', '고친 본문');
  expect(button('다시 시도')).toBeNull();
  expect(upload()).toBeNull();

  // when
  await press('피드에서 확인');

  // then
  expect(server.count(CREATE)).toBe(1);
  expect(screen.getByText('사진 정리 중…')).toBeOnTheScreen();
});

describe('videos', () => {
  const TOO_MANY = '영상은 한 게시물에 3개까지 올릴 수 있어요.';
  const TOO_LONG = '3분 이하 영상만 올릴 수 있어요. 갤러리에서 잘라서 다시 골라 주세요.';
  const INTERRUPTED = '올리기가 중단됐어요. 다시 올려 주세요.';
  const DAILY_LIMIT = '오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요.';

  it('keeps only three videos and says so when a fourth is picked', async () => {
    // given
    mockServer({});
    pickMedia('vpvvv');
    await renderApp('/posts/new');

    // when
    await press('사진·영상 고르기');

    // then: 앞에서부터 영상 3개와 사진만 들어간다.
    expect(screen.getByText(TOO_MANY)).toBeOnTheScreen();
    expect(screen.getAllByLabelText(/번째 영상/)).toHaveLength(3);
    expect(screen.getByLabelText('2번째 사진')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^5번째/)).toBeNull();
    expect(prepareVideo).toHaveBeenCalledTimes(3);
  });

  it('counts the videos already in the strip', async () => {
    // given
    mockServer({});
    pickMedia('vv');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    pickMedia('vv');
    await press('사진·영상 고르기');

    // then
    expect(screen.getAllByLabelText(/번째 영상/)).toHaveLength(3);
    expect(screen.getByText(TOO_MANY)).toBeOnTheScreen();
  });

  it('leaves out a video over three minutes and keeps the rest', async () => {
    // given
    mockServer({});
    pickMedia('pv');
    jest.mocked(checkVideoAsset).mockRejectedValueOnce(new VideoError(TOO_LONG));
    await renderApp('/posts/new');

    // when
    await press('사진·영상 고르기');

    // then: 압축하지 않는다.
    expect(screen.getByText(TOO_LONG)).toBeOnTheScreen();
    expect(screen.getByLabelText('1번째 사진')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/번째 영상/)).toBeNull();
    expect(prepareVideo).not.toHaveBeenCalled();
  });

  it('shows the video length on its tile', async () => {
    // given
    mockServer({});
    pickMedia('v');
    await renderApp('/posts/new');

    // when
    await press('사진·영상 고르기');

    // then
    expect(screen.getByText('2:41')).toBeOnTheScreen();
    expect(screen.getByLabelText('1번째 영상, 2분 41초')).toBeOnTheScreen();
  });

  it('shows which video is being prepared', async () => {
    // given: 둘째 영상을 절반쯤 줄였다.
    mockServer({});
    pickMedia('vv');
    jest.mocked(prepareVideo).mockImplementationOnce(async (asset) => preparedVideo(asset));
    jest.mocked(prepareVideo).mockImplementationOnce(
      (_asset, onProgress) =>
        new Promise<PreparedVideo>(() => {
          onProgress(0.5);
        }),
    );
    await renderApp('/posts/new');

    // when
    await press('사진·영상 고르기');

    // then
    expect(screen.getByText('준비 중 2/2')).toBeOnTheScreen();
    expect(screen.getByRole('progressbar', { name: '준비 중 2/2' })).toHaveProp(
      'accessibilityValue',
      { min: 0, max: 100, now: 75 },
    );
    expect(upload()).toBeDisabled();
  });

  it('sends the picked photos and video in order and shows upload progress', async () => {
    // given
    const server = mockServer({ [CREATE]: ok(draft) });
    pickMedia('pvp');
    jest.mocked(uploadMedia).mockImplementation(
      (_uploads, _media, onProgress) =>
        new Promise<void>(() => {
          onProgress({
            sentBytes: 3150,
            totalBytes: 7002,
            fileIndex: 2,
            fileCount: 3,
            fromBytes: true,
          });
        }),
    );
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await press('올리기');

    // then
    expect(server.calls.find((call) => `${call.method} ${call.path}` === CREATE)?.body).toEqual({
      media: [
        { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1536 },
        { contentType: 'video/mp4', byteSize: 5000, width: 720, height: 1280, durationMs: 161_000 },
        { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1536 },
      ],
    });
    expect(screen.getByText('올리는 중 2/3 · 44%')).toBeOnTheScreen();
    expect(activateKeepAwakeAsync).toHaveBeenCalled();
    expect(Video.activateBackgroundTask).toHaveBeenCalled();
  });

  it('shows only the file count until byte progress arrives', async () => {
    // given: 네이티브 바이트 진행률이 아직 오지 않았다.
    mockServer({ [CREATE]: ok(draft) });
    pickMedia('pvp');
    let report = (_: Parameters<Parameters<typeof uploadMedia>[2]>[0]) => {};
    jest.mocked(uploadMedia).mockImplementation(
      (_uploads, _media, onProgress) =>
        new Promise<void>(() => {
          report = onProgress;
          onProgress({
            sentBytes: 0,
            totalBytes: 7002,
            fileIndex: 1,
            fileCount: 3,
            fromBytes: false,
          });
        }),
    );
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await press('올리기');

    // then
    expect(screen.getByText('올리는 중 1/3')).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();

    // when: 바이트 진행률이 온다.
    await act(async () =>
      report({ sentBytes: 3150, totalBytes: 7002, fileIndex: 2, fileCount: 3, fromBytes: true }),
    );

    // then
    expect(screen.getByText('올리는 중 2/3 · 44%')).toBeOnTheScreen();
  });

  it('shows the daily limit, not an interruption, when the draft is refused after leaving the app', async () => {
    // given
    appState().mockClear();
    let refuse = () => {};
    mockServer({
      [CREATE]: () =>
        new Promise((resolve) => {
          refuse = () => resolve(fail(429, 'POST_VIDEO_DAILY_LIMIT', DAILY_LIMIT));
        }),
    });
    pickMedia('v');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await type('본문', '오늘 초록 완등');
    await press('올리기');

    // when: 앱을 떠났다 돌아오니 서버가 거절했다.
    await leaveAndReturn();
    await act(async () => refuse());
    await flush();

    // then
    expect(screen.getByText(DAILY_LIMIT)).toBeOnTheScreen();
    expect(screen.queryByText(INTERRUPTED)).toBeNull();
    expect(screen.getByLabelText('1번째 영상, 2분 41초')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('오늘 초록 완등')).toBeOnTheScreen();
    expect(button('다시 올리기')).toBeNull();
  });

  it('shows the too-long message, not an interruption, after leaving the app', async () => {
    // given
    appState().mockClear();
    mockServer({});
    pickMedia('v');
    let reject = (_: Error) => {};
    jest
      .mocked(checkVideoAsset)
      .mockImplementationOnce(() => new Promise<number>((_resolve, fail) => (reject = fail)));
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await leaveAndReturn();
    await act(async () => reject(new VideoError(TOO_LONG)));
    await flush();

    // then
    expect(screen.getByText(TOO_LONG)).toBeOnTheScreen();
    expect(screen.queryByText(INTERRUPTED)).toBeNull();
  });

  it('says the upload stopped after leaving the app and lets me upload again', async () => {
    // given
    appState().mockClear();
    const server = mockServer({ [CREATE]: ok(draft), [PUBLISH]: ok(post({ id: 31 })) });
    pickMedia('v');
    let failUpload = () => {};
    jest.mocked(uploadMedia).mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          failUpload = () =>
            reject(new VideoError('영상을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.'));
        }),
    );
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await type('본문', '오늘 초록 완등');
    await press('올리기');

    // when: 앱을 떠났다 돌아오니 올리기가 실패해 있다.
    await leaveAndReturn();
    await act(async () => failUpload());
    await flush();

    // then: 고른 영상과 본문은 그대로다.
    expect(screen.getByText(INTERRUPTED)).toBeOnTheScreen();
    expect(screen.getByLabelText('1번째 영상, 2분 41초')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('오늘 초록 완등')).toBeOnTheScreen();
    expect(deactivateKeepAwake).toHaveBeenCalled();
    expect(Video.deactivateBackgroundTask).toHaveBeenCalled();
    expect(deleteAsync).not.toHaveBeenCalled();

    // when: 처음부터 다시 올린다.
    await press('다시 올리기');

    // then
    expect(server.count(CREATE)).toBe(2);
    expect(server.count(PUBLISH)).toBe(1);
  });

  it('keeps the media and body when the daily video limit is reached', async () => {
    // given
    const server = mockServer({
      [CREATE]: fail(429, 'POST_VIDEO_DAILY_LIMIT', DAILY_LIMIT),
    });
    pickMedia('v');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await type('본문', '오늘 초록 완등');

    // when
    await press('올리기');

    // then
    expect(screen.getByText(DAILY_LIMIT)).toBeOnTheScreen();
    expect(screen.getByLabelText('1번째 영상, 2분 41초')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('오늘 초록 완등')).toBeOnTheScreen();
    expect(uploadMedia).not.toHaveBeenCalled();
    expect(server.count(CREATE)).toBe(1);
  });

  it('deletes the temp files of a video I take out of the strip', async () => {
    // given
    mockServer({});
    pickMedia('v');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await act(async () =>
      screen
        .getByLabelText('1번째 영상, 2분 41초')
        .props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }),
    );
    await flush();

    // then
    expect(screen.queryByLabelText(/번째 영상/)).toBeNull();
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/1.mp4', { idempotent: true });
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/1.jpg', { idempotent: true });
  });

  it('deletes the temp files after the post is published', async () => {
    // given
    mockServer({
      [CREATE]: ok(draft),
      [PUBLISH]: ok(post({ id: 31, status: 'PENDING', mine: true })),
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      '/posts/mine/in-progress': ok([post({ id: 31, status: 'PENDING', mine: true })]),
    });
    pickMedia('v');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await press('올리기');

    // then
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/1.mp4', { idempotent: true });
  });

  it('stops compressing without an error when I leave the screen', async () => {
    // given: 영상을 줄이는 중이다.
    pickMedia('v');
    let reject = (_: Error) => {};
    jest.mocked(prepareVideo).mockImplementationOnce(
      (_asset, _onProgress, onCancelId) =>
        new Promise<PreparedVideo>((_resolve, fail) => {
          onCancelId('job-1');
          reject = fail;
        }),
    );
    mockServer({
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      '/posts/mine/in-progress': ok([]),
    });
    const app = await renderApp('/posts/new');
    await press('사진·영상 고르기');
    expect(screen.getByText('준비 중 1/1')).toBeOnTheScreen();

    // when
    await act(async () => router.dismissTo('/feed'));
    await flush();
    await act(async () =>
      reject(new VideoError('영상을 준비하지 못했어요. 다른 영상을 골라 주세요.')),
    );
    await flush();

    // then
    expect(app.getPathname()).toBe('/feed');
    expect(Video.cancelCompression).toHaveBeenCalledWith('job-1');
    expect(screen.queryByText('영상을 준비하지 못했어요. 다른 영상을 골라 주세요.')).toBeNull();
  });

  it('does not start compressing when I leave while the video length is checked', async () => {
    // given: 길이 확인이 끝나기 전에 떠난다.
    pickMedia('v');
    let resolveCheck = (_: number) => {};
    jest
      .mocked(checkVideoAsset)
      .mockImplementationOnce(() => new Promise<number>((resolve) => (resolveCheck = resolve)));
    mockServer({
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      '/posts/mine/in-progress': ok([]),
    });
    const app = await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await act(async () => router.dismissTo('/feed'));
    await flush();
    await act(async () => resolveCheck(161_000));
    await flush();

    // then
    expect(app.getPathname()).toBe('/feed');
    expect(prepareVideo).not.toHaveBeenCalled();
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
    expect(Video.activateBackgroundTask).not.toHaveBeenCalled();
  });

  it('cancels the compression whose id arrives after I leave', async () => {
    // given: 압축기가 취소 id를 돌려주기 전에 떠난다.
    pickMedia('v');
    let giveId = (_: string) => {};
    let reject = (_: Error) => {};
    jest.mocked(prepareVideo).mockImplementationOnce(
      (_asset, _onProgress, onCancelId) =>
        new Promise<PreparedVideo>((_resolve, fail) => {
          giveId = onCancelId;
          reject = fail;
        }),
    );
    mockServer({
      '/posts?size=10': ok({ items: [], nextCursor: null }),
      '/posts/mine/in-progress': ok([]),
    });
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await act(async () => router.dismissTo('/feed'));
    await flush();
    expect(Video.cancelCompression).not.toHaveBeenCalled();
    await act(async () => giveId('job-late'));
    await act(async () => reject(new Error('cancelled')));
    await flush();

    // then
    expect(Video.cancelCompression).toHaveBeenCalledWith('job-late');
  });

  it('says the preparation stopped when it fails after leaving the app', async () => {
    // given
    appState().mockClear();
    mockServer({});
    pickMedia('v');
    let reject = (_: Error) => {};
    jest
      .mocked(prepareVideo)
      .mockImplementationOnce(
        () => new Promise<PreparedVideo>((_resolve, fail) => (reject = fail)),
      );
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await leaveAndReturn();
    await act(async () =>
      reject(new VideoError('영상을 준비하지 못했어요. 다른 영상을 골라 주세요.')),
    );
    await flush();

    // then
    expect(screen.getByText(INTERRUPTED)).toBeOnTheScreen();
    expect(screen.queryByText('영상을 준비하지 못했어요. 다른 영상을 골라 주세요.')).toBeNull();
  });
});
