import { AppState } from 'react-native';

import { act, fireEvent, screen } from 'expo-router/testing-library';
import { VideoView } from 'expo-video';

import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { videoSound } from '@/lib/video-sound';

import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { comment } from '@/test-utils/comments';
import { media, post } from '@/test-utils/posts';
import { press, type } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

const mockPlayer = {
  loop: true,
  muted: true,
  audioMixingMode: 'mixWithOthers',
  playing: false,
  play: jest.fn(),
  pause: jest.fn(),
  replaceAsync: jest.fn(async () => {}),
  addListener: jest.fn((event: string, listener: (payload: unknown) => void) => {
    mockListeners.set(event, [...(mockListeners.get(event) ?? []), listener]);
    return { remove: jest.fn() };
  }),
};
const mockListeners = new Map<string, ((payload: unknown) => void)[]>();
async function emit(event: string, payload: unknown) {
  await act(async () => mockListeners.get(event)?.forEach((listener) => listener(payload)));
}
jest.mock('expo-video', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    useVideoPlayer: (_source: unknown, setup?: (player: unknown) => void) => {
      setup?.(mockPlayer);
      return mockPlayer;
    },
    VideoView: jest.fn((props: Record<string, unknown>) => (
      <MockView testID="video-view" {...props} />
    )),
  };
});
jest.mock('@/hooks/use-autoplay-allowed', () => ({ useAutoplayAllowed: jest.fn() }));

beforeEach(() => {
  mockListeners.clear();
  videoSound.reset();
  mockPlayer.loop = true;
  mockPlayer.muted = true;
  mockPlayer.playing = false;
  mockPlayer.play.mockClear();
  mockPlayer.pause.mockClear();
  mockPlayer.replaceAsync.mockClear();
  jest.mocked(VideoView).mockClear();
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
});

it('sends a guest to the login screen when the post needs sign-in', async () => {
  // given
  await startAs(null);
  mockServer({ '/posts/4': fail(401, 'AUTH_REQUIRED', '로그인이 필요합니다.') });

  // when
  const app = await renderApp('/posts/4');

  // then
  expect(app.getPathname()).toBe('/login');
});

it('shows the hidden notice on my hidden post', async () => {
  // given
  await startAs('USER');
  mockServer({
    '/posts/5': ok(
      post({
        id: 5,
        mine: true,
        status: 'HIDDEN',
        media: [media(51, { url: null, thumbnailUrl: null })],
      }),
    ),
  });

  // when
  await renderApp('/posts/5');

  // then
  expect(screen.getByText('운영 정책에 따라 숨겨졌어요')).toBeOnTheScreen();
  expect(screen.getByText('오늘 초록 문제 완등')).toBeOnTheScreen();
});

it('shows not found for a missing post', async () => {
  // given
  await startAs('USER');
  mockServer({ '/posts/6': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없습니다.') });

  // when
  await renderApp('/posts/6');

  // then
  expect(screen.getByText('게시물을 찾을 수 없어요')).toBeOnTheScreen();
});

it('blocks the author and goes back from the detail', async () => {
  // given: 피드에서 상세로 들어왔다
  await startAs('USER');
  const server = mockServer({
    '/posts?size=10': ok({ items: [post({ id: 5 })], nextCursor: null }),
    '/posts/mine/in-progress': ok([]),
    '/posts/5': ok(post({ id: 5 })),
    'POST /blocks': {
      status: 201,
      body: {
        success: true,
        data: { userId: 7, nickname: '달이', blockedAt: '2026-11-24T03:00:00Z' },
      },
    },
  });
  const app = await renderApp('/feed');
  await press('달이의 게시물 열기');
  expect(app.getPathname()).toBe('/posts/5');

  // when
  await press('달이의 게시물 메뉴');
  await press('달이님 차단');
  await press('차단 확정');

  // then
  expect(server.calls.find((c) => c.path === '/blocks')?.body).toEqual({ userId: 7 });
  expect(app.getPathname()).toBe('/feed');
});

describe('comments', () => {
  const comments = (items: unknown[], nextCursor: string | null = null) =>
    ok({ items, nextCursor });

  it('lists comments oldest first under the post', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/8': ok(post({ id: 8 })),
      '/posts/8/comments?size=20': comments([
        comment({ id: 1, body: '먼저 단 댓글' }),
        comment({ id: 2, body: '나중에 단 댓글', author: { id: 9, nickname: '구름', profileImageUrl: null } }),
      ]),
    });

    // when
    await renderApp('/posts/8');

    // then
    expect(screen.getByText('오늘 초록 문제 완등')).toBeOnTheScreen();
    const order = screen
      .getAllByText(/먼저 단 댓글|나중에 단 댓글/)
      .map((node) => node.props.children);
    expect(order).toEqual(['먼저 단 댓글', '나중에 단 댓글']);
  });

  it('expands replies on demand', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      '/posts/8': ok(post({ id: 8 })),
      '/posts/8/comments?size=20': comments([comment({ id: 1, replyCount: 1 })]),
      '/posts/8/comments?size=20&parentId=1': comments([
        comment({ id: 3, parentId: 1, body: '답글이에요', replyToNickname: '바위' }),
      ]),
    });
    await renderApp('/posts/8');
    expect(screen.queryByText(/답글이에요/)).not.toBeOnTheScreen();

    // when
    await press('답글 1개 보기');

    // then
    expect(screen.getByText(/답글이에요/)).toBeOnTheScreen();
    expect(screen.getByText('@바위')).toBeOnTheScreen();
    expect(server.count('/posts/8/comments?size=20&parentId=1')).toBe(1);
  });

  it('lists comments on my hidden post', async () => {
    // given
    await startAs('USER');
    const server = mockServer({
      '/posts/8': ok(post({ id: 8, mine: true, status: 'HIDDEN' })),
      '/posts/8/comments?size=20': comments([comment({ id: 1, body: '남은 댓글' })]),
    });

    // when
    await renderApp('/posts/8');

    // then
    expect(screen.getByText('남은 댓글')).toBeOnTheScreen();
    expect(server.count('/posts/8/comments?size=20')).toBe(1);
  });

  it('asks signed-out users to log in instead of loading comments', async () => {
    // given: 최근 글은 비로그인도 본다
    await startAs(null);
    const server = mockServer({ '/posts/8': ok(post({ id: 8 })) });

    // when
    await renderApp('/posts/8');

    // then
    expect(screen.getByText('로그인하고 댓글을 볼 수 있어요')).toBeOnTheScreen();
    expect(server.calls.some((c) => c.path.includes('/comments'))).toBe(false);
  });

  it('appends a new reply under its parent', async () => {
    // given: 답글 하나가 달린 댓글을 펼쳐 둔다
    await startAs('USER');
    const server = mockServer({
      '/posts/8': ok(post({ id: 8 })),
      '/posts/8/comments?size=20': comments([comment({ id: 1, replyCount: 1 })]),
      '/posts/8/comments?size=20&parentId=1': comments([
        comment({
          id: 3,
          parentId: 1,
          body: '먼저 온 답글',
          replyToNickname: '바위',
          author: { id: 9, nickname: '구름', profileImageUrl: null },
        }),
      ]),
      'POST /posts/8/comments': {
        status: 201,
        body: {
          success: true,
          data: comment({
            id: 9,
            parentId: 1,
            body: '새 답글이에요',
            replyToNickname: '바위',
            mine: true,
            deletable: true,
            author: { id: 2, nickname: '나', profileImageUrl: null },
          }),
        },
      },
    });
    await renderApp('/posts/8');
    await press('답글 1개 보기');

    // when: 부모 댓글에 답글을 단다
    await press('바위의 댓글에 답글');
    expect(screen.getByText('바위님에게 답글')).toBeOnTheScreen();
    await type('댓글 입력', ' 새 답글이에요 ');
    await press('게시');

    // then
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({
      body: '새 답글이에요',
      replyToCommentId: 1,
    });
    const replies = screen.getAllByText(/먼저 온 답글|새 답글이에요/);
    expect(replies).toHaveLength(2);
    expect(screen.getByText(/먼저 온 답글/)).toBe(replies[0]);
    expect(screen.getByText(/새 답글이에요/)).toBe(replies[1]);
    expect(screen.queryByText('바위님에게 답글')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('댓글 입력').props.value).toBe('');
  });

  it('expands a collapsed parent after replying to it', async () => {
    // given: 답글이 아직 없는 댓글
    await startAs('USER');
    mockServer({
      '/posts/8': ok(post({ id: 8 })),
      '/posts/8/comments?size=20': comments([comment({ id: 1, replyCount: 0 })]),
      '/posts/8/comments?size=20&parentId=1': comments([
        comment({ id: 9, parentId: 1, body: '첫 답글이에요', replyToNickname: '바위' }),
      ]),
      'POST /posts/8/comments': {
        status: 201,
        body: {
          success: true,
          data: comment({ id: 9, parentId: 1, body: '첫 답글이에요', replyToNickname: '바위' }),
        },
      },
    });
    await renderApp('/posts/8');

    // when
    await press('바위의 댓글에 답글');
    await type('댓글 입력', '첫 답글이에요');
    await press('게시');

    // then
    expect(screen.getByText(/첫 답글이에요/)).toBeOnTheScreen();
  });

  it('hides the input on a hidden post', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/8': ok(post({ id: 8, mine: true, status: 'HIDDEN' })),
      '/posts/8/comments?size=20': comments([]),
    });

    // when
    await renderApp('/posts/8');

    // then
    expect(screen.queryByLabelText('댓글 입력')).not.toBeOnTheScreen();
  });

  it('shows the input on a visible post', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/8': ok(post({ id: 8 })),
      '/posts/8/comments?size=20': comments([]),
    });

    // when
    await renderApp('/posts/8');

    // then
    expect(screen.getByLabelText('댓글 입력')).toBeOnTheScreen();
  });
});

describe('video', () => {
  const VIDEO_URL = 'https://media.test/p/92/v.mp4';
  const withVideo = post({
    id: 9,
    media: [
      media(92, {
        type: 'VIDEO',
        url: VIDEO_URL,
        posterUrl: 'https://media.test/p/92/d.webp',
        durationMs: 42_000,
      }),
    ],
  });
  const lastVideoProps = () => jest.mocked(VideoView).mock.lastCall?.[0];
  // 테스트에는 레이아웃이 없어 넓이를 알려 줘야 장이 그려진다.
  async function layOut() {
    await fireEvent(screen.getByTestId('media-carousel'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 450 } },
    });
    await flush();
  }

  it('plays a video page once with native controls and sound', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/9': ok(withVideo),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });

    // when
    await renderApp('/posts/9');
    await layOut();

    // then
    expect(mockPlayer.replaceAsync).toHaveBeenCalledWith(VIDEO_URL);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    expect(mockPlayer.loop).toBe(false);
    expect(mockPlayer.muted).toBe(false);
    expect(lastVideoProps()?.nativeControls).toBe(true);
  });

  it('starts muted when sound was turned off in the app', async () => {
    // given: 피드에서 소리를 켰다가 껐다
    videoSound.set(false);
    videoSound.set(true);
    await startAs('USER');
    mockServer({
      '/posts/9': ok(withVideo),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });

    // when
    await renderApp('/posts/9');

    // then
    expect(mockPlayer.muted).toBe(true);
  });

  it('waits for the play button when autoplay is not allowed', async () => {
    // given
    jest.mocked(useAutoplayAllowed).mockReturnValue(false);
    await startAs('USER');
    mockServer({
      '/posts/9': ok(withVideo),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });

    // when
    await renderApp('/posts/9');
    await layOut();

    // then
    expect(mockPlayer.replaceAsync).toHaveBeenCalledWith(VIDEO_URL);
    expect(mockPlayer.play).not.toHaveBeenCalled();
    expect(lastVideoProps()?.nativeControls).toBe(true);
  });

  it('pauses the video when leaving the detail', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/9': ok(withVideo),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
      '/posts/9/likes?size=20': ok({ items: [], nextCursor: null }),
    });
    const app = await renderApp('/posts/9');
    mockPlayer.playing = true;
    mockPlayer.pause.mockClear();

    // when
    await press('좋아요 4개');

    // then
    expect(app.getPathname()).toBe('/posts/9/likes');
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('loads a video only when its page is swiped to and pauses when swiped away', async () => {
    // given: 사진 다음에 영상
    await startAs('USER');
    const mixed = { ...withVideo, media: [media(91), withVideo.media[0]] };
    mockServer({
      '/posts/9': ok(mixed),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });
    await renderApp('/posts/9');
    await layOut();
    expect(mockPlayer.replaceAsync).not.toHaveBeenCalled();
    const swipeTo = async (page: number) => {
      await fireEvent(screen.getByTestId('media-pages'), 'momentumScrollEnd', {
        nativeEvent: { contentOffset: { x: 360 * page, y: 0 } },
      });
      await flush();
    };

    // when
    await swipeTo(1);

    // then
    expect(mockPlayer.replaceAsync).toHaveBeenCalledWith(VIDEO_URL);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);

    // when
    mockPlayer.pause.mockClear();
    await swipeTo(0);

    // then
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  describe('coming back from the likes list', () => {
    async function openThenLeave(userPaused: boolean) {
      await startAs('USER');
      mockServer({
        '/posts/9': ok(withVideo),
        '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
        '/posts/9/likes?size=20': ok({ items: [], nextCursor: null }),
      });
      await renderApp('/posts/9');
      await layOut();
      await emit('playingChange', { isPlaying: true });
      if (userPaused) {
        await emit('playingChange', { isPlaying: false });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(500);
        });
      }
      await press('좋아요 4개');
      await emit('playingChange', { isPlaying: false });
      mockPlayer.play.mockClear();
      await press('뒤로');
    }

    it('resumes a video that was playing', async () => {
      // given / when
      await openThenLeave(false);

      // then
      expect(mockPlayer.play).toHaveBeenCalledTimes(1);
      expect(mockPlayer.replaceAsync).toHaveBeenCalledTimes(1);
    });

    it('keeps a video the user paused paused', async () => {
      // given / when
      await openThenLeave(true);

      // then
      expect(mockPlayer.play).not.toHaveBeenCalled();
    });
  });

  it('pauses the video when the app goes to the background', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/9': ok(withVideo),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });
    const listen = jest.mocked(AppState.addEventListener);
    listen.mockClear();
    await renderApp('/posts/9');
    mockPlayer.pause.mockClear();

    // when
    await act(async () =>
      listen.mock.calls.forEach(([type, on]) => type === 'change' && on('background')),
    );

    // then
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('does not load the video of a hidden post', async () => {
    // given
    await startAs('USER');
    mockServer({
      '/posts/9': ok({ ...withVideo, mine: true, status: 'HIDDEN' }),
      '/posts/9/comments?size=20': ok({ items: [], nextCursor: null }),
    });

    // when
    await renderApp('/posts/9');

    // then
    expect(mockPlayer.replaceAsync).not.toHaveBeenCalled();
  });
});
