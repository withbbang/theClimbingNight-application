import { AppState } from 'react-native';

import { deleteAsync } from 'expo-file-system/legacy';
import { launchImageLibraryAsync, type ImagePickerAsset } from 'expo-image-picker';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { act, fireEvent, screen } from 'expo-router/testing-library';

import { Video } from 'react-native-compressor';

import { checkVideoAsset, prepareVideo, type PreparedVideo } from '@/lib/prepare-video';
import { uploadMedia } from '@/lib/upload-media';
import type { PhotoEditorProps } from '@/components/feed/PhotoEditor';
import { CENTERED } from '@/lib/photo-crop';
import type { PhotoDraft } from '@/lib/post-draft';
import {
  PhotoError,
  loadPhotoDraft,
  prepareEditedPhoto,
  type PhotoSource,
  type PreparedPhoto,
} from '@/lib/upload-photos';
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
  loadPhotoDraft: jest.fn(),
  prepareEditedPhoto: jest.fn(),
}));
jest.mock('@/lib/upload-media', () => ({ uploadMedia: jest.fn() }));
// 자르기 제스처는 화면 테스트에서 움직일 수 없으니, 편집 화면이 받은 props를 기억해 결과를 직접 넘긴다.
let mockEditorProps: PhotoEditorProps | null = null;
jest.mock('@/components/feed/PhotoEditor', () => {
  const { createElement } = jest.requireActual('react');
  const actual = jest.requireActual('@/components/feed/PhotoEditor');
  return {
    PhotoEditor: (props: PhotoEditorProps) => {
      mockEditorProps = props;
      return createElement(actual.PhotoEditor, props);
    },
  };
});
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

function pickedPhoto(n: number): ImagePickerAsset {
  return { uri: `file:///picked/${n}.heic`, width: 4032, height: 3024, type: 'image' };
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

/** 긴 변 1080 미리보기. 원본 크기를 비율대로 줄인다. */
function previewOf(asset: ImagePickerAsset): PhotoSource {
  const scale = 1080 / Math.max(asset.width, asset.height);
  return {
    uri: asset.uri,
    previewUri: asset.uri.replace('/picked/', '/cache/preview-').replace('.heic', '.jpg'),
    width: Math.round(asset.width * scale),
    height: Math.round(asset.height * scale),
  };
}

function processed(source: PhotoSource): PreparedPhoto {
  return {
    kind: 'photo',
    uri: source.uri.replace('/picked/', '/cache/').replace('.heic', '.jpg'),
    width: 2048,
    height: 1536,
    byteSize: 1001,
    contentType: 'image/jpeg',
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
  jest.mocked(loadPhotoDraft).mockReset().mockImplementation(async (asset) => previewOf(asset));
  jest
    .mocked(prepareEditedPhoto)
    .mockReset()
    .mockImplementation(async (source) => processed(source));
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
  // 고르자마자 편집 화면이 열린다. 닫으면 줄에 고른 사진이 있다.
  await press('편집 취소');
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

describe('photo editing', () => {
  const RESET_NOTICE = '첫 장이 바뀌어 자르기를 다시 맞췄어요';
  const PICK_FAILED = '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.';
  const VIDEO_FAILED = '영상을 준비하지 못했어요. 다른 영상을 골라 주세요.';
  const LANDSCAPE = 1080 / 810;
  const feedRoutes = {
    '/posts?size=10': ok({ items: [], nextCursor: null }),
    '/posts/mine/in-progress': ok([]),
  };

  const done = () => press('완료');
  const editorOpen = () => button('완료') !== null;
  const processedUris = () =>
    jest.mocked(prepareEditedPhoto).mock.calls.map(([source]) => source.uri);

  function deferred<T>() {
    let resolve = (_: T) => {};
    let reject = (_: Error) => {};
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }

  async function removeTile(label: string) {
    await act(async () =>
      screen
        .getByLabelText(label)
        .props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }),
    );
    await flush();
  }

  it('opens the editor with the first new photo after picking', async () => {
    // given: 사진 둘을 이미 골라 편집했다.
    mockServer({});
    pickMedia('pp');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    expect(screen.getByText('1/2')).toBeOnTheScreen();
    await done();
    expect(editorOpen()).toBe(false);

    // when: 영상과 사진을 더 고른다.
    pickMedia('vp');
    await press('사진·영상 고르기');

    // then: 편집 화면은 사진만 세고 새로 고른 사진부터 보인다.
    expect(editorOpen()).toBe(true);
    expect(screen.getByText('3/3')).toBeOnTheScreen();
  });

  it('opens the editor while a picked video is still compressing', async () => {
    // given
    mockServer({});
    pickMedia('vp');
    jest.mocked(prepareVideo).mockImplementationOnce(() => new Promise<PreparedVideo>(() => {}));
    await renderApp('/posts/new');

    // when
    await press('사진·영상 고르기');

    // then: 영상은 고른 자리에서 준비 중이다.
    expect(editorOpen()).toBe(true);
    expect(screen.getByText('1/1')).toBeOnTheScreen();
    expect(prepareVideo).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('1번째 영상, 준비 중')).toBeOnTheScreen();
    expect(screen.getByLabelText('2번째 사진')).toBeOnTheScreen();
  });

  it('reopens the editor at the photo I tap', async () => {
    // given
    mockServer({});
    pickMedia('ppp');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await done();

    // when
    await press('2번째 사진');

    // then
    expect(screen.getByText('2/3')).toBeOnTheScreen();
  });

  it('processes the edited photos after done and sends them in picked order', async () => {
    // given
    const server = mockServer({ [CREATE]: ok(draft) });
    jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
    pickMedia('pvp');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await done();

    // then: 첫 장 비율로, 고른 순서대로 한 장씩 처리한다.
    expect(processedUris()).toEqual(['file:///picked/1.heic', 'file:///picked/3.heic']);
    expect(jest.mocked(prepareEditedPhoto).mock.calls[0].slice(1)).toEqual([
      LANDSCAPE,
      CENTERED,
      null,
    ]);

    // when
    await press('올리기');

    // then: 이미 처리한 사진은 다시 처리하지 않는다.
    expect(prepareEditedPhoto).toHaveBeenCalledTimes(2);
    expect(
      (
        server.calls.find((call) => `${call.method} ${call.path}` === CREATE)
          ?.body as { media: { contentType: string }[] } | undefined
      )?.media.map((item) => item.contentType),
    ).toEqual(['image/jpeg', 'video/mp4', 'image/jpeg']);
  });

  it('discards the edit when I close the editor', async () => {
    // given: 편집 화면에서 1:1을 골랐다.
    mockServer({ [CREATE]: ok(draft) });
    jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
    pickMedia('p');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: '1:1' })));

    // when
    await press('편집 취소');

    // then: 처리하지 않고, 올릴 때는 들어오기 전 비율(원본)로 처리한다.
    expect(editorOpen()).toBe(false);
    expect(prepareEditedPhoto).not.toHaveBeenCalled();
    await press('올리기');
    expect(jest.mocked(prepareEditedPhoto).mock.calls[0][1]).toBe(LANDSCAPE);
  });

  it('processes unprocessed photos before uploading', async () => {
    // given: 편집 화면을 닫아 아무것도 처리하지 않았다.
    const server = mockServer({ [CREATE]: ok(draft) });
    jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
    pickMedia('pp');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await press('편집 취소');

    // when
    await press('올리기');

    // then
    expect(processedUris()).toEqual(['file:///picked/1.heic', 'file:///picked/2.heic']);
    expect(server.calls.find((call) => `${call.method} ${call.path}` === CREATE)?.body).toEqual({
      media: [
        { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1536 },
        { contentType: 'image/jpeg', byteSize: 1001, width: 2048, height: 1536 },
      ],
    });
  });

  it('waits for video compression before processing photos', async () => {
    // given: 영상을 줄이는 중에 편집을 마친다.
    mockServer({});
    pickMedia('pv');
    const video = deferred<PreparedVideo>();
    jest.mocked(prepareVideo).mockImplementationOnce(() => video.promise);
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await done();

    // then: 한 번에 하나만 디코딩한다.
    expect(prepareEditedPhoto).not.toHaveBeenCalled();
    expect(screen.getByText('준비 중 2/2')).toBeOnTheScreen();

    // when
    await act(async () =>
      video.resolve(preparedVideo({ uri: 'file:///picked/2.mov', width: 1080, height: 1920 })),
    );
    await flush();

    // then
    expect(processedUris()).toEqual(['file:///picked/1.heic']);
  });

  it('tells me the crops were reset when removing the first photo changes the ratio', async () => {
    // given: 가로 사진 다음에 세로 사진을 골라 처리했다.
    mockServer({ [CREATE]: ok(draft) });
    jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
    jest.mocked(launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///picked/1.heic', width: 4032, height: 3024, type: 'image' },
        { uri: 'file:///picked/2.heic', width: 3024, height: 4032, type: 'image' },
      ],
    });
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await done();
    expect(screen.queryByText(RESET_NOTICE)).toBeNull();

    // when
    await removeTile('1번째 사진');

    // then: 세로 사진이 첫 장이 되어 다시 처리해야 한다.
    expect(screen.getByText(RESET_NOTICE)).toBeOnTheScreen();
    await press('올리기');
    expect(processedUris()).toEqual([
      'file:///picked/1.heic',
      'file:///picked/2.heic',
      'file:///picked/2.heic',
    ]);
    expect(jest.mocked(prepareEditedPhoto).mock.calls[2].slice(1)).toEqual([0.8, CENTERED, null]);
  });

  it('resets to original and tells me when a failed video makes another item first while editing', async () => {
    // given: 첫 장이 영상이라 원본 비율만 보이는 편집 화면이 열려 있다.
    mockServer({});
    pickMedia('vp');
    const video = deferred<PreparedVideo>();
    jest.mocked(prepareVideo).mockImplementationOnce(() => video.promise);
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    expect(screen.getByRole('tab', { name: '1:1' })).toBeDisabled();

    // when: 편집하는 사이 영상 준비가 실패하고, 편집을 마친다.
    await act(async () => video.reject(new VideoError(VIDEO_FAILED)));
    await flush();
    await done();

    // then: 사진이 첫 장이 된 비율로 다시 맞춰 처리한다.
    expect(screen.getByText(RESET_NOTICE)).toBeOnTheScreen();
    expect(screen.getByText(VIDEO_FAILED)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/번째 영상/)).toBeNull();
    expect(jest.mocked(prepareEditedPhoto).mock.calls[0].slice(1)).toEqual([
      LANDSCAPE,
      CENTERED,
      null,
    ]);
  });

  it('keeps my crops when I switch from 1:1 to 원본 inside the editor', async () => {
    // given: 1:1로 편집을 마친 뒤 사진을 눌러 다시 연다.
    mockServer({});
    pickMedia('p');
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: '1:1' })));
    await done();
    await press('1번째 사진');
    const editor = mockEditorProps as PhotoEditorProps;
    const moved = { centerX: 0.4, centerY: 0.5, zoom: 2 };

    // when: 편집 화면에서 원본으로 바꾸고 자르기를 옮긴 뒤 완료한다(제스처 대신 편집 결과를 직접 넘긴다).
    await act(async () =>
      editor.onDone(
        editor.photos.map((photo: PhotoDraft) => ({ ...photo, crop: moved })),
        'original',
      ),
    );
    await flush();

    // then: 첫 장은 그대로이니 옮긴 자르기로 처리하고 안내하지 않는다.
    expect(jest.mocked(prepareEditedPhoto).mock.calls.at(-1)?.slice(1)).toEqual([
      LANDSCAPE,
      moved,
      null,
    ]);
    expect(screen.queryByText(RESET_NOTICE)).toBeNull();
  });

  it('processes once when I tap 올리기 twice quickly', async () => {
    // given: 처리하지 않은 사진 하나, 처리가 오래 걸린다.
    mockServer({});
    pickMedia('p');
    jest
      .mocked(prepareEditedPhoto)
      .mockImplementationOnce(() => new Promise<PreparedPhoto>(() => {}));
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await press('편집 취소');

    // when: 다시 그려지기 전에 두 번 누른다.
    const send = screen.getByRole('button', { name: '올리기' });
    await act(async () => {
      fireEvent.press(send);
      fireEvent.press(send);
    });
    await flush();

    // then
    expect(prepareEditedPhoto).toHaveBeenCalledTimes(1);
  });

  it('does not process after the preparation stopped because I left the app', async () => {
    // given: 영상을 줄이는 중에 편집을 마쳤다.
    appState().mockClear();
    mockServer({});
    pickMedia('pv');
    const video = deferred<PreparedVideo>();
    jest.mocked(prepareVideo).mockImplementationOnce(() => video.promise);
    await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await done();

    // when: 앱을 떠났다 돌아오니 압축이 실패해 있다.
    await leaveAndReturn();
    await act(async () => video.reject(new VideoError(VIDEO_FAILED)));
    await flush();

    // then: 다시 고르게 하고, 사진 처리는 다음 [완료]나 [올리기]로 미룬다.
    expect(screen.getByText('올리기가 중단됐어요. 다시 올려 주세요.')).toBeOnTheScreen();
    expect(prepareEditedPhoto).not.toHaveBeenCalled();
    expect(upload()).toBeEnabled();
  });

  it('leaves out a photo that fails to process and says so', async () => {
    // given: 둘째 사진은 처리하다 실패한다(디코딩 오류).
    mockServer({});
    pickMedia('pp');
    jest
      .mocked(prepareEditedPhoto)
      .mockImplementationOnce(async (source) => processed(source))
      .mockRejectedValueOnce(new Error('skia decode failed'));
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await done();

    // then
    expect(screen.getByText(PICK_FAILED)).toBeOnTheScreen();
    expect(screen.getByLabelText('1번째 사진')).toBeOnTheScreen();
    expect(screen.queryByLabelText('2번째 사진')).toBeNull();
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/preview-2.jpg', { idempotent: true });
    expect(upload()).toBeEnabled();
  });

  it('blocks picking, removing, editing and uploading while processing', async () => {
    // given
    mockServer({});
    pickMedia('pp');
    jest
      .mocked(prepareEditedPhoto)
      .mockImplementationOnce(() => new Promise<PreparedPhoto>(() => {}));
    await renderApp('/posts/new');
    await press('사진·영상 고르기');

    // when
    await done();

    // then
    expect(screen.getByRole('progressbar', { name: '사진 처리 중 1/2' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '사진·영상 고르기' })).toBeDisabled();
    expect(upload()).toBeDisabled();
    const tile = screen.getByLabelText('1번째 사진');
    expect(tile).toBeDisabled();
    expect(tile.props.accessibilityActions).toBeUndefined();
    await act(async () => fireEvent.press(tile));
    expect(editorOpen()).toBe(false);
  });

  it('deletes preview and processed files and stops processing when I leave', async () => {
    // given: 첫 장은 처리했고 둘째 장을 처리하는 중이다.
    mockServer(feedRoutes);
    pickMedia('ppp');
    const second = deferred<PreparedPhoto>();
    jest
      .mocked(prepareEditedPhoto)
      .mockImplementationOnce(async (source) => processed(source))
      .mockImplementationOnce(() => second.promise);
    const app = await renderApp('/posts/new');
    await press('사진·영상 고르기');
    await done();

    // when: 떠난 뒤에 둘째 장 처리가 끝난다.
    await act(async () => router.dismissTo('/feed'));
    await flush();
    await act(async () => second.resolve(processed(previewOf(pickedPhoto(2)))));
    await flush();

    // then: 셋째 장은 처리하지 않고, 임시 파일을 모두 지운다.
    expect(app.getPathname()).toBe('/feed');
    expect(prepareEditedPhoto).toHaveBeenCalledTimes(2);
    for (const uri of [
      'file:///cache/preview-1.jpg',
      'file:///cache/preview-2.jpg',
      'file:///cache/preview-3.jpg',
      'file:///cache/1.jpg',
      'file:///cache/2.jpg',
    ]) {
      expect(deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
    }
  });

  describe('interruptions and races', () => {
    const INTERRUPTED = '올리기가 중단됐어요. 다시 올려 주세요.';

    it('keeps the photos and says processing stopped when it fails after leaving the app', async () => {
      // given: 완료 뒤 첫 장을 처리하는 중이다.
      appState().mockClear();
      mockServer({});
      pickMedia('pp');
      const first = deferred<PreparedPhoto>();
      jest.mocked(prepareEditedPhoto).mockImplementationOnce(() => first.promise);
      await renderApp('/posts/new');
      await press('사진·영상 고르기');
      await done();
      expect(activateKeepAwakeAsync).toHaveBeenCalled();

      // when: 앱을 떠났다 돌아오니 처리가 실패해 있다.
      await leaveAndReturn();
      await act(async () => first.reject(new Error('skia decode failed')));
      await flush();

      // then: 사진(자르기·필터 포함)을 빼지 않고 다시 올리게 한다. 남은 사진은 처리하지 않는다.
      expect(screen.getByText(INTERRUPTED)).toBeOnTheScreen();
      expect(screen.queryByText(PICK_FAILED)).toBeNull();
      expect(screen.getByLabelText('1번째 사진')).toBeOnTheScreen();
      expect(screen.getByLabelText('2번째 사진')).toBeOnTheScreen();
      expect(prepareEditedPhoto).toHaveBeenCalledTimes(1);
      expect(deactivateKeepAwake).toHaveBeenCalled();
      expect(upload()).toBeEnabled();
    });

    it('treats a processing failure as a real failure when I left the app before processing', async () => {
      // given: 고른 뒤 앱을 떠났다 돌아왔다.
      appState().mockClear();
      mockServer({});
      pickMedia('p');
      jest.mocked(prepareEditedPhoto).mockRejectedValueOnce(new Error('skia decode failed'));
      await renderApp('/posts/new');
      await press('사진·영상 고르기');
      await press('편집 취소');
      await leaveAndReturn();

      // when
      await press('올리기');

      // then
      expect(screen.getByText(PICK_FAILED)).toBeOnTheScreen();
      expect(screen.queryByText(INTERRUPTED)).toBeNull();
      expect(screen.queryByLabelText('1번째 사진')).toBeNull();
    });

    it('says picking stopped when loading a photo fails after leaving the app', async () => {
      // given: 첫 사진 미리보기를 만드는 중이다.
      appState().mockClear();
      mockServer({});
      pickMedia('vpp');
      const first = deferred<PhotoSource>();
      jest.mocked(loadPhotoDraft).mockImplementationOnce(() => first.promise);
      await renderApp('/posts/new');
      await press('사진·영상 고르기');

      // when
      await leaveAndReturn();
      await act(async () => first.reject(new PhotoError(PICK_FAILED)));
      await flush();

      // then: 남은 것도 준비하지 않고, 자리만 잡은 영상도 남기지 않는다.
      expect(screen.getByText(INTERRUPTED)).toBeOnTheScreen();
      expect(loadPhotoDraft).toHaveBeenCalledTimes(1);
      expect(prepareVideo).not.toHaveBeenCalled();
      expect(screen.queryByLabelText(/번째 영상/)).toBeNull();
    });

    it('takes out videos left waiting when preparing stops unexpectedly', async () => {
      // given: 영상 다음 사진을 읽다가 예상 못 한 오류가 난다.
      mockServer({});
      let reads = 0;
      const broken = {
        uri: 'file:///picked/2.heic',
        width: 4032,
        height: 3024,
        get type() {
          reads += 1;
          if (reads > 1) {
            throw new Error('broken asset');
          }
          return 'image' as const;
        },
      };
      jest.mocked(launchImageLibraryAsync).mockResolvedValue({
        canceled: false,
        assets: [
          { uri: 'file:///picked/1.mov', width: 1080, height: 1920, type: 'video', duration: 161_000 },
          broken,
        ],
      });
      await renderApp('/posts/new');

      // when
      await press('사진·영상 고르기');

      // then: 뺄 수도 올릴 수도 없는 대기 영상이 남지 않는다.
      expect(screen.getByText(PICK_FAILED)).toBeOnTheScreen();
      expect(screen.queryByLabelText(/번째 영상/)).toBeNull();
      expect(upload()).toBeDisabled();
    });

    it('keeps the strip locked between processing and the upload starting', async () => {
      // given: 처리하지 않은 사진 하나를 올린다.
      mockServer({ [CREATE]: ok(draft) });
      jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
      pickMedia('p');
      const first = deferred<PreparedPhoto>();
      jest.mocked(prepareEditedPhoto).mockImplementationOnce(() => first.promise);
      await renderApp('/posts/new');
      await press('사진·영상 고르기');
      await press('편집 취소');
      await press('올리기');

      // when: 처리가 끝나고, 올리기 상태가 화면에 닿기 전(타이머 전)이다.
      await act(async () => first.resolve(processed(previewOf(pickedPhoto(1)))));

      // then: 올리는 파일을 빼거나 편집할 수 없다.
      const tile = screen.getByLabelText('1번째 사진');
      expect(tile).toBeDisabled();
      expect(tile.props.accessibilityActions).toBeUndefined();
      await act(async () =>
        tile.props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }),
      );
      await act(async () => fireEvent.press(tile));
      expect(screen.getByLabelText('1번째 사진')).toBeOnTheScreen();
      expect(editorOpen()).toBe(false);
      expect(deleteAsync).not.toHaveBeenCalledWith('file:///cache/1.jpg', { idempotent: true });
    });

    it('says why nothing was sent when the first photo fails while uploading', async () => {
      // given: 가로 사진 다음 세로 사진, 처리하지 않았다.
      const server = mockServer({ [CREATE]: ok(draft) });
      jest.mocked(uploadMedia).mockImplementation(() => new Promise<void>(() => {}));
      jest.mocked(launchImageLibraryAsync).mockResolvedValue({
        canceled: false,
        assets: [pickedPhoto(1), { ...pickedPhoto(2), width: 3024, height: 4032 }],
      });
      jest.mocked(prepareEditedPhoto).mockRejectedValueOnce(new Error('skia decode failed'));
      await renderApp('/posts/new');
      await press('사진·영상 고르기');
      await press('편집 취소');

      // when
      await press('올리기');

      // then: 남은 사진은 바뀐 첫 장 비율로 처리하고, 보내지 않은 이유를 보인다.
      expect(screen.getByText(PICK_FAILED)).toBeOnTheScreen();
      expect(server.count(CREATE)).toBe(0);
      expect(jest.mocked(prepareEditedPhoto).mock.calls[1].slice(1)).toEqual([0.8, CENTERED, null]);

      // when: 다시 누르면 보낸다.
      await press('올리기');

      // then
      expect(server.count(CREATE)).toBe(1);
      expect(prepareEditedPhoto).toHaveBeenCalledTimes(2);
    });
  });
});
