import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { CropFrame } from '@/components/feed/CropFrame';
import { CENTERED, clampCrop, zoomAround } from '@/lib/photo-crop';

const FRAME = { x: 46, y: 20, width: 309, height: 309 };

const PHOTO = { width: 1080, height: 720 };

async function show(onChange: jest.Mock = jest.fn()) {
  await render(
    <GestureHandlerRootView>
      <CropFrame
        image={null}
        size={PHOTO}
        ratio={1}
        crop={CENTERED}
        matrix={null}
        stage={{ width: 402, height: 349 }}
        frame={FRAME}
        label="1번째 사진 자르기"
        onChange={onChange}
      />
    </GestureHandlerRootView>,
  );
}

it('places the frame border and gesture area at the frame position in the stage', async () => {
  // given / when
  await show();

  // then
  const style = StyleSheet.flatten(screen.getByLabelText('1번째 사진 자르기').props.style);
  expect(style).toMatchObject({ position: 'absolute', left: 46, top: 20, width: 309, height: 309 });
});

it('draws the preview on an sRGB canvas so the filter matrix runs on the same values as the saved file', async () => {
  // given / when
  await show();

  // then: 기본값(p3)이면 행렬이 P3 값에 걸려 저장 결과(sRGB)와 색이 달라진다.
  const canvases = screen.container.queryAll((node) => node.props.colorSpace !== undefined);
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) expect(canvas.props.colorSpace).toBe('srgb');
});

it('zooms around the point between the fingers instead of the frame center', async () => {
  // given
  const onChange = jest.fn();
  await show(onChange);
  const pinch = createGestureController('crop-pinch');
  const focal = { focalX: 60, focalY: 154.5 };

  // when
  await act(async () => {
    pinch.begin(focal);
    pinch.activate({ ...focal, scale: 1 });
    pinch.update({ ...focal, scale: 2 });
    pinch.end({ ...focal, scale: 2 });
  });

  // then: 손가락 아래(틀 왼쪽) 지점이 그대로 있게 중심이 왼쪽으로 옮겨진다.
  const expected = clampCrop(
    PHOTO,
    1,
    zoomAround(PHOTO, 1, FRAME, CENTERED, 2, { x: focal.focalX, y: focal.focalY }),
  );
  expect(expected.centerX).toBeLessThan(0.45);
  expect(onChange).toHaveBeenCalledTimes(1);
  const crop = onChange.mock.calls[0][0];
  expect(crop.zoom).toBe(2);
  expect(crop.centerX).toBeCloseTo(expected.centerX, 10);
  expect(crop.centerY).toBeCloseTo(expected.centerY, 10);
});

it('moves the photo only once when dragging and pinching together', async () => {
  // given
  const onChange = jest.fn();
  await show(onChange);
  const pan = createGestureController('crop-pan');
  const pinch = createGestureController('crop-pinch');

  // when: 두 손가락이 배율 그대로 왼쪽으로 30px 옮겨 간다. 끌기와 핀치 초점이 함께 움직인다.
  await act(async () => {
    pan.begin({ translationX: 0, translationY: 0 });
    pinch.begin({ focalX: 154.5, focalY: 154.5 });
    pan.activate({ translationX: 0, translationY: 0 });
    pinch.activate({ focalX: 154.5, focalY: 154.5, scale: 1 });
    pan.update({ translationX: -30, translationY: 0 });
    pinch.update({ focalX: 124.5, focalY: 154.5, scale: 1 });
    pinch.end({ focalX: 124.5, focalY: 154.5, scale: 1 });
    pan.end({ translationX: -30, translationY: 0 });
  });

  // then: 1배에서 화면 30px = 원본 30 × 720/309 px. 한 번만 더해진다.
  expect(onChange).toHaveBeenCalledTimes(1);
  const crop = onChange.mock.calls[0][0];
  expect(crop.zoom).toBe(1);
  expect(crop.centerX).toBeCloseTo(0.5 + (30 * 720) / 309 / 1080, 10);
  expect(crop.centerY).toBeCloseTo(0.5, 10);
});

it('shows the photo without the filter on a long press', async () => {
  // given
  await show();
  const hold = createGestureController('crop-hold');

  // when
  await act(async () => {
    hold.begin();
    hold.activate();
  });

  // then
  expect(screen.getByText('필터 전')).toBeOnTheScreen();
});

it('does not turn the filter off when the long press fires during a drag', async () => {
  // given
  await show();
  const pan = createGestureController('crop-pan');
  const hold = createGestureController('crop-hold');

  // when: 천천히 끌어 끌기가 먼저 시작된 뒤 꾹 누르기 시간이 찬다.
  await act(async () => {
    pan.begin();
    hold.begin();
    pan.activate({ translationX: 0, translationY: 0 });
    pan.update({ translationX: 5, translationY: 0 });
    hold.activate();
  });

  // then
  expect(screen.queryByText('필터 전')).toBeNull();
});

it('does not turn the filter off when the long press fires during a pinch', async () => {
  // given
  await show();
  const pinch = createGestureController('crop-pinch');
  const hold = createGestureController('crop-hold');

  // when
  await act(async () => {
    pinch.begin({ focalX: 154.5, focalY: 154.5 });
    hold.begin();
    pinch.activate({ focalX: 154.5, focalY: 154.5, scale: 1 });
    hold.activate();
  });

  // then
  expect(screen.queryByText('필터 전')).toBeNull();
});

it('starts dragging after a small move so ordinary drags begin before the hold time', async () => {
  // given / when
  await show();

  // then: 끌기가 작은 움직임에 바로 시작돼야, 꾹 누르기 시간이 찰 때 moving이 서 있어 비교 보기가 켜지지 않는다.
  const config = (id: string) =>
    (getByGestureTestId(id) as unknown as { config: { minDist?: number } }).config;
  expect(config('crop-pan').minDist).toBeLessThanOrEqual(4);
});

it('keeps the unfiltered view until release when a still hold turns into a slow drag', async () => {
  // given: 손가락을 거의 멈춘 채 꾹 누르기 시간이 먼저 찼다
  await show();
  const pan = createGestureController('crop-pan');
  const hold = createGestureController('crop-hold');
  await act(async () => {
    pan.begin();
    hold.begin();
    hold.activate();
  });
  expect(screen.getByText('필터 전')).toBeOnTheScreen();

  // when: 그 뒤 천천히 끌기 시작하면
  await act(async () => {
    pan.activate({ translationX: 0, translationY: 0 });
    pan.update({ translationX: 30, translationY: 0 });
  });

  // then: 비교 보기가 꺼졌다 켜지지 않고 그대로다. 손을 떼야 꺼진다
  expect(screen.getByText('필터 전')).toBeOnTheScreen();
  const holdConfig = (
    getByGestureTestId('crop-hold') as unknown as {
      config: { maxDist?: number; shouldCancelWhenOutside?: boolean };
    }
  ).config;
  // 네이티브는 허용 거리를 넘거나 틀 밖으로 나가면 손을 떼기 전에 취소한다. 둘 다 막혀 있어야 한다.
  expect(holdConfig.maxDist).toBeGreaterThan(1000);
  expect(holdConfig.shouldCancelWhenOutside).toBe(false);
  await act(async () => {
    pan.end();
    hold.end();
  });
  expect(screen.queryByText('필터 전')).toBeNull();
});
