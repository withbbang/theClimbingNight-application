import { useEffect } from 'react';
import { AppState, Text } from 'react-native';

import { useIsFocused } from 'expo-router';
import { useVideoPlayer } from 'expo-video';

import { act, render, screen } from '@testing-library/react-native';

import {
  FeedVideoProvider,
  resetFeedMuted,
  useFeedVideo,
} from '@/components/feed/FeedVideoProvider';
import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { media, post } from '@/test-utils/posts';
import type { PostResponse } from '@/types/api/post';

jest.mock('expo-router', () => ({ useIsFocused: jest.fn() }));
jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));
jest.mock('expo', () => ({ useEventListener: jest.fn() }));
jest.mock('@/hooks/use-autoplay-allowed', () => ({ useAutoplayAllowed: jest.fn() }));

function video(id: number) {
  return media(id, { type: 'VIDEO', url: `https://media.test/p/${id}/v.mp4`, durationMs: 5_000 });
}

const posts: PostResponse[] = [
  post({ id: 1, media: [video(11)] }),
  post({ id: 2, media: [video(21)] }),
  post({ id: 3, media: [media(31)] }),
];

interface Deferred {
  url: string | null;
  resolve: () => void;
  reject: (error: Error) => void;
}

let replaces: Deferred[];
const player = {
  loop: false,
  muted: false,
  audioMixingMode: 'auto',
  play: jest.fn(),
  pause: jest.fn(),
  replaceAsync: jest.fn(),
};

const latest: { current: ReturnType<typeof useFeedVideo> } = { current: null };
function Probe() {
  const value = useFeedVideo();
  useEffect(() => {
    latest.current = value;
  });
  return (
    <Text>
      {`active:${value?.activeId ?? '-'} loaded:${value?.loadedId ?? '-'} failed:${value?.failedId ?? '-'}`}
    </Text>
  );
}

async function show() {
  return render(
    <FeedVideoProvider posts={posts}>
      <Probe />
    </FeedVideoProvider>,
  );
}

async function see(...postIds: number[]) {
  await act(async () => {
    latest.current!.reportVisible(postIds);
  });
}

async function settle(index: number) {
  await act(async () => {
    replaces[index].resolve();
  });
}

beforeEach(() => {
  replaces = [];
  latest.current = null;
  resetFeedMuted();
  player.play.mockReset();
  player.pause.mockReset();
  player.replaceAsync
    .mockReset()
    .mockImplementation(
      (url: string | null) =>
        new Promise<void>((resolve, reject) => replaces.push({ url, resolve, reject })),
    );
  jest.mocked(useVideoPlayer).mockImplementation((_source, setup) => {
    setup?.(player as never);
    return player as never;
  });
  jest.mocked(useIsFocused).mockReturnValue(true);
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
});

it('loads the top visible video and plays it once loaded', async () => {
  // given
  await show();

  // when
  await see(1, 2);
  await settle(0);

  // then
  expect(player.replaceAsync).toHaveBeenCalledWith('https://media.test/p/11/v.mp4');
  expect(player.play).toHaveBeenCalledTimes(1);
  expect(screen.getByText('active:11 loaded:11 failed:-')).toBeOnTheScreen();
});

it('sets the feed playback options on the player', async () => {
  // given / when
  await show();

  // then
  expect(player.loop).toBe(true);
  expect(player.muted).toBe(true);
  expect(player.audioMixingMode).toBe('mixWithOthers');
});

it('ignores an older load that finishes after a newer one', async () => {
  // given: 첫 카드를 불러오는 중에 둘째 카드로 내려감
  await show();
  await see(1);
  await see(2);

  // when
  await settle(1);
  await settle(0);

  // then
  expect(player.play).toHaveBeenCalledTimes(1);
  expect(screen.getByText('active:21 loaded:21 failed:-')).toBeOnTheScreen();
});

it('clears the loaded video as soon as another one is chosen', async () => {
  // given
  await show();
  await see(1);
  await settle(0);

  // when
  await see(2);

  // then: 새 영상이 붙기 전까지 어떤 카드도 플레이어를 그리지 않는다
  expect(screen.getByText('active:21 loaded:- failed:-')).toBeOnTheScreen();
});

it('pauses when the top card has no video', async () => {
  // given
  await show();
  await see(1);
  await settle(0);

  // when
  await see(3);

  // then
  expect(player.pause).toHaveBeenCalled();
  expect(screen.getByText('active:- loaded:11 failed:-')).toBeOnTheScreen();
});

it('resumes without reloading when the same video comes back', async () => {
  // given
  await show();
  await see(1);
  await settle(0);
  await see(3);

  // when
  await see(1);

  // then
  expect(player.replaceAsync).toHaveBeenCalledTimes(1);
  expect(player.play).toHaveBeenCalledTimes(2);
});

it('reloads the same video when it comes back with a new address', async () => {
  // given: 불러온 영상이 숨김 → 복원으로 새 공개 키를 받음(예전 파일은 지워짐)
  const view = await show();
  await see(1);
  await settle(0);
  const restored = [
    post({
      id: 1,
      media: [
        media(11, { type: 'VIDEO', url: 'https://media.test/p/99/v.mp4', durationMs: 5_000 }),
      ],
    }),
    ...posts.slice(1),
  ];

  // when
  await view.rerender(
    <FeedVideoProvider posts={restored}>
      <Probe />
    </FeedVideoProvider>,
  );
  await settle(1);

  // then
  expect(player.replaceAsync).toHaveBeenCalledTimes(2);
  expect(player.replaceAsync).toHaveBeenLastCalledWith('https://media.test/p/99/v.mp4');
  expect(player.play).toHaveBeenCalledTimes(2);
  expect(screen.getByText('active:11 loaded:11 failed:-')).toBeOnTheScreen();
});

it('does not play a load that was overtaken by a pause', async () => {
  // given
  await show();
  await see(1);
  await see(3);

  // when
  await settle(0);

  // then
  expect(player.play).not.toHaveBeenCalled();
});

it('plays the video picked by the swiped page', async () => {
  // given
  const many = [post({ id: 1, media: [media(10), video(11)] })];
  await render(
    <FeedVideoProvider posts={many}>
      <Probe />
    </FeedVideoProvider>,
  );
  await see(1);
  expect(player.replaceAsync).not.toHaveBeenCalled();

  // when
  await act(async () => latest.current!.reportPage(1, 1));

  // then
  expect(player.replaceAsync).toHaveBeenCalledWith('https://media.test/p/11/v.mp4');
});

it('marks the video as failed when loading fails', async () => {
  // given
  await show();
  await see(1);

  // when
  await act(async () => replaces[0].reject(new Error('net')));

  // then
  expect(screen.getByText('active:11 loaded:- failed:11')).toBeOnTheScreen();
});

it('does not autoplay when autoplay is not allowed', async () => {
  // given
  jest.mocked(useAutoplayAllowed).mockReturnValue(false);
  await show();

  // when
  await see(1);

  // then
  expect(player.replaceAsync).not.toHaveBeenCalled();
  expect(screen.getByText('active:- loaded:- failed:-')).toBeOnTheScreen();
});

it('pauses when the feed tab loses focus', async () => {
  // given
  const view = await show();
  await see(1);
  await settle(0);

  // when
  jest.mocked(useIsFocused).mockReturnValue(false);
  await view.rerender(
    <FeedVideoProvider posts={posts}>
      <Probe />
    </FeedVideoProvider>,
  );

  // then
  expect(player.pause).toHaveBeenCalled();
});

it('pauses when the app goes to the background', async () => {
  // given
  await show();
  await see(1);
  await settle(0);
  const listener = jest
    .mocked(AppState.addEventListener)
    .mock.calls.map(([, handler]) => handler)
    .at(-1)!;

  // when
  await act(async () => listener('background'));

  // then
  expect(player.pause).toHaveBeenCalled();
});

it('keeps the sound on for the next video after unmuting', async () => {
  // given
  await show();
  await see(1);
  await settle(0);

  // when
  await act(async () => latest.current!.toggleMuted());
  await see(2);
  await settle(1);

  // then
  expect(latest.current!.muted).toBe(false);
  expect(player.muted).toBe(false);
  expect(player.audioMixingMode).toBe('auto');
});

it('remembers the sound choice after the feed remounts', async () => {
  // given
  const view = await show();
  await act(async () => latest.current!.toggleMuted());
  await view.unmount();

  // when
  await show();

  // then
  expect(latest.current!.muted).toBe(false);
});

it('offers nothing outside the provider', async () => {
  // given / when
  await render(<Probe />);

  // then
  expect(latest.current).toBeNull();
});
