import { fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import type { VideoPlayer } from 'expo-video';

import { FeedVideoContext } from '@/components/feed/FeedVideoProvider';
import { MediaCarousel } from '@/components/feed/MediaCarousel';
import { media } from '@/test-utils/posts';

jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));

const VIDEO = media(22, {
  type: 'VIDEO',
  url: 'https://media.test/p/22/v.mp4',
  posterUrl: 'https://media.test/p/22/d.webp',
  durationMs: 61_000,
});

async function show(props: Partial<Parameters<typeof MediaCarousel>[0]> = {}) {
  await render(
    <GestureHandlerRootView>
      <MediaCarousel media={[media(11), VIDEO]} {...props} />
    </GestureHandlerRootView>,
  );
  await fireEvent(screen.getByTestId('media-carousel'), 'layout', {
    nativeEvent: { layout: { width: 360, height: 450 } },
  });
}

it('reports the page after swiping', async () => {
  // given
  const onPageChange = jest.fn();
  await show({ onPageChange });

  // when
  await fireEvent(screen.getByTestId('media-pages'), 'momentumScrollEnd', {
    nativeEvent: { contentOffset: { x: 360, y: 0 } },
  });

  // then
  expect(onPageChange).toHaveBeenLastCalledWith(1);
});

it('starts on the first page', async () => {
  // given / when
  const onPageChange = jest.fn();
  await show({ onPageChange });

  // then
  expect(onPageChange).toHaveBeenCalledWith(0);
});

it('draws a video slide with its poster and length', async () => {
  // given / when
  await show();

  // then
  expect(screen.getByText('1:01')).toBeOnTheScreen();
  expect(screen.getByLabelText('사진·영상 2개 중 2번째, 영상 1분 1초')).toBeOnTheScreen();
});

it('opens the post when the video slide is tapped', async () => {
  // given
  const onPress = jest.fn();
  await show({ media: [VIDEO], onPress });

  // when
  await fireGestureHandler(getByGestureTestId('photo-single-tap'));

  // then
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('limits finger travel for a single tap but not for a double tap', async () => {
  // given / when
  await show({ onPress: jest.fn(), onDoubleTap: jest.fn() });

  // then: 튕겨 스크롤해도 한 번 탭이 되지 않고, 두 번째 탭이 조금 비껴 떨어져도 두 번 탭이 된다
  const config = (id: string) =>
    (getByGestureTestId(id) as unknown as { config: { maxDist?: number } }).config;
  expect(config('photo-single-tap').maxDist).toBe(10);
  expect(config('photo-double-tap').maxDist).toBeUndefined();
});

it('leaves touches on a video slide to the native controls in the detail', async () => {
  // given / when: 상세는 기본 재생 버튼을 쓴다
  await render(
    <GestureHandlerRootView>
      <FeedVideoContext.Provider
        value={{
          player: {} as VideoPlayer,
          activeId: VIDEO.id,
          loadedId: VIDEO.id,
          failedId: null,
          allowed: true,
          controls: true,
          muted: false,
          toggleMuted: jest.fn(),
          reportPage: jest.fn(),
          reportVisible: jest.fn(),
        }}
      >
        <MediaCarousel media={[VIDEO]} onPress={jest.fn()} />
      </FeedVideoContext.Provider>
    </GestureHandlerRootView>,
  );
  await fireEvent(screen.getByTestId('media-carousel'), 'layout', {
    nativeEvent: { layout: { width: 360, height: 450 } },
  });

  // then: 영상 위에 누르기 층이 없다
  expect(screen.queryByLabelText(/게시물 열기/)).toBeNull();
  // 슬라이드 라벨은 남는다
  expect(screen.getByLabelText('사진·영상 1개 중 1번째, 영상 1분 1초')).toBeOnTheScreen();
});
