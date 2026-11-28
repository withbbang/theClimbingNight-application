import { Platform, View } from 'react-native';

import type { VideoPlayer } from 'expo-video';

import { fireEvent, render, screen } from '@testing-library/react-native';

import { FeedVideoContext, type FeedVideoValue } from '@/components/feed/FeedVideoProvider';
import { VideoSlide } from '@/components/feed/VideoSlide';
import { media } from '@/test-utils/posts';

jest.mock('expo-video', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    useVideoPlayer: jest.fn(),
    VideoView: (props: Record<string, unknown>) => <MockView testID="video-view" {...props} />,
  };
});

const VIDEO = media(21, {
  type: 'VIDEO',
  url: 'https://media.test/p/21/v.mp4',
  posterUrl: 'https://media.test/p/21/d.webp',
  durationMs: 42_000,
});

function value(over: Partial<FeedVideoValue> = {}): FeedVideoValue {
  return {
    player: {} as VideoPlayer,
    activeId: VIDEO.id,
    loadedId: VIDEO.id,
    failedId: null,
    allowed: true,
    controls: false,
    muted: true,
    toggleMuted: jest.fn(),
    reportPage: jest.fn(),
    reportVisible: jest.fn(),
    ...over,
  };
}

async function show(ctx: FeedVideoValue | null, active = true) {
  return render(
    <FeedVideoContext.Provider value={ctx}>
      <View style={{ width: 360, height: 450 }}>
        <VideoSlide item={VIDEO} active={active} />
      </View>
    </FeedVideoContext.Provider>,
  );
}

it('does not draw the video when the slide is not active', async () => {
  // given / when
  await show(value({ activeId: 99 }), false);

  // then
  expect(screen.queryByTestId('video-view')).toBeNull();
});

it('draws the shared player without native controls when active and loaded', async () => {
  // given / when
  await show(value());

  // then
  const view = screen.getByTestId('video-view');
  expect(view.props.nativeControls).toBe(false);
  expect(view.props.contentFit).toBe('cover');
});

it('keeps only the poster while the player still holds another video', async () => {
  // given / when: 다른 카드의 영상을 아직 불러오는 중
  await show(value({ loadedId: 99 }));

  // then
  expect(screen.queryByTestId('video-view')).toBeNull();
});

it('shows a message when the video fails to play', async () => {
  // given / when
  await show(value({ failedId: VIDEO.id }));

  // then
  expect(screen.getByText('영상을 재생할 수 없어요.')).toBeOnTheScreen();
  expect(screen.queryByTestId('video-view')).toBeNull();
});

it('shows the length in the corner', async () => {
  // given / when
  await show(value({ activeId: 99 }), false);

  // then
  expect(screen.getByText('0:42')).toBeOnTheScreen();
});

it('toggles the sound with the sound button', async () => {
  // given
  const ctx = value();
  await show(ctx);

  // when
  await fireEvent.press(screen.getByRole('button', { name: '소리 켜기' }));

  // then
  expect(ctx.toggleMuted).toHaveBeenCalledTimes(1);
});

it('labels the sound button by the current state', async () => {
  // given / when
  await show(value({ muted: false }));

  // then
  expect(screen.getByRole('button', { name: '소리 끄기' })).toBeOnTheScreen();
});

it('shows only the play icon when autoplay is not allowed', async () => {
  // given / when
  await show(value({ allowed: false }));

  // then
  expect(screen.getByTestId('video-play-icon')).toBeOnTheScreen();
  expect(screen.queryByTestId('video-view')).toBeNull();
  expect(screen.queryByRole('button', { name: /소리/ })).toBeNull();
});

it('shows the play icon outside the feed', async () => {
  // given / when: 플레이어가 없는 화면(상세 등)
  await show(null, false);

  // then
  expect(screen.getByTestId('video-play-icon')).toBeOnTheScreen();
  expect(screen.queryByTestId('video-view')).toBeNull();
});

describe('with native controls (detail)', () => {
  const realOS = Platform.OS;
  afterEach(() => {
    Platform.OS = realOS;
  });

  it('draws the player with native controls even when autoplay is not allowed', async () => {
    // given / when
    await show(value({ controls: true, allowed: false }));

    // then
    const view = screen.getByTestId('video-view');
    expect(view.props.nativeControls).toBe(true);
    expect(screen.queryByTestId('video-play-icon')).toBeNull();
    expect(screen.queryByText('0:42')).toBeNull();
  });

  it('leaves the sound button to the native controls on iOS', async () => {
    // given
    Platform.OS = 'ios';

    // when
    await show(value({ controls: true }));

    // then
    expect(screen.queryByRole('button', { name: /소리/ })).toBeNull();
  });

  it('adds its own sound button on Android', async () => {
    // given
    Platform.OS = 'android';

    // when
    await show(value({ controls: true }));

    // then
    expect(screen.getByRole('button', { name: '소리 켜기' })).toBeOnTheScreen();
  });
});
