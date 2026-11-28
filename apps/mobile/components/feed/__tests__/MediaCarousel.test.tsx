import { fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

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
