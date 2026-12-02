import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import * as Haptics from 'expo-haptics';

import { Canvas, ColorMatrix, Group, Image, Rect, type SkImage } from '@shopify/react-native-skia';
import {
  GestureDetector,
  useLongPressGesture,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { clampCrop, MAX_ZOOM, rectSize, zoomAround, type Crop, type Size } from '@/lib/photo-crop';

/** 놓기 전에는 틀 밖으로 조금 더 밀리고 당겨진다. 놓으면 `clampCrop`으로 돌아온다. */
const UNDER_ZOOM = 0.85;
const OVER_ZOOM = MAX_ZOOM * 1.15;
const SHADE_OPACITY = 0.62;
/**
 * 끌기가 시작되는 거리. 꾹 누르기 허용 거리(기본 10pt)보다 짧아야, 천천히 끌 때 꾹 누르기 시간이 차기 전에
 * 끌기가 먼저 시작돼 필터가 꺼졌다 켜지지 않는다.
 */
const PAN_START_DISTANCE = 4;
/**
 * 꾹 누르기는 손가락이 움직여도 떼기 전까지 끝나지 않게 한다. 거의 멈춘 채 시간이 차 비교 보기가 켜진 뒤 천천히 끌면,
 * 허용 거리(기본 10pt)를 넘는 순간 꺼졌다가 손을 떼면 다시 필터가 돌아와 깜빡인다. 켜진 비교 보기는 손을 뗄 때만 끈다.
 * 틀 밖으로 나가도 취소하지 않는다(shouldCancelWhenOutside). 끌기·확대가 먼저 시작됐으면 시간이 차도 켜지 않는다(onActivate의 moving 검사).
 */
const HOLD_MAX_DISTANCE = 100_000;

export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CropFrameProps {
  image: SkImage | null;
  /** 미리보기 크기. 중심은 0~1이라 원본과 비율만 같으면 된다. */
  size: Size;
  ratio: number;
  crop: Crop;
  matrix: number[] | null;
  /** 캔버스가 덮는 무대 크기와 그 안의 틀 위치. */
  stage: Size;
  frame: FrameRect;
  label: string;
  onChange: (crop: Crop) => void;
}

function clampBetween(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, value));
}

/**
 * 틀은 고정하고 사진을 끌고(한 손가락) 확대한다(두 손가락). 틀 밖은 어둡게 보이고,
 * 놓으면 빈 곳이 생기지 않게 스프링으로 돌아온다. 두 번 탭은 확대 없음, 꾹 누르면 필터 없이 본다.
 */
export function CropFrame({
  image,
  size,
  ratio,
  crop,
  matrix,
  stage,
  frame,
  label,
  onChange,
}: CropFrameProps) {
  const { colors, motion, radius } = useTheme();
  const reduced = useReducedMotion();
  const [comparing, setComparing] = useState(false);
  const centerX = useSharedValue(crop.centerX);
  const centerY = useSharedValue(crop.centerY);
  const zoom = useSharedValue(crop.zoom);
  const pinchFrom = useSharedValue(crop.zoom);
  const panning = useSharedValue(false);
  const pinching = useSharedValue(false);
  /** 손가락이 닿기만 한 게 아니라 끌기·확대가 실제로 시작됐는지. 그동안 꾹 누르기는 무시한다. */
  const moving = useSharedValue(false);
  const grid = useSharedValue(0);
  // 저장할 때 자르는 `cropRect`와 같은 식이라 미리보기와 결과가 어긋나지 않는다.
  const base = rectSize(size, ratio, 1);

  function moveTo(next: Crop) {
    if (reduced) {
      centerX.set(next.centerX);
      centerY.set(next.centerY);
      zoom.set(next.zoom);
      return;
    }
    centerX.set(withSpring(next.centerX, motion.spring));
    centerY.set(withSpring(next.centerY, motion.spring));
    zoom.set(withSpring(next.zoom, motion.spring));
  }

  // 비율이 바뀌어 자르기가 처음으로 돌아가면 그 자리로 미끄러진다.
  useEffect(() => {
    moveTo(crop);
    // moveTo는 매번 새로 만들어지지만 crop 값이 바뀔 때만 움직이면 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crop.centerX, crop.centerY, crop.zoom, ratio]);

  /** 손을 모두 떼면 원본 안으로 당겨 넣고 결과를 알린다. */
  function settle(next: Crop) {
    const clamped = clampCrop(size, ratio, next);
    moveTo(clamped);
    onChange(clamped);
  }

  const shown = useDerivedValue(() => {
    const scale = (frame.width * zoom.get()) / base.width;
    const width = size.width * scale;
    const height = size.height * scale;
    return {
      x: frame.x + frame.width / 2 - centerX.get() * width,
      y: frame.y + frame.height / 2 - centerY.get() * height,
      width,
      height,
    };
  });
  const x = useDerivedValue(() => shown.get().x);
  const y = useDerivedValue(() => shown.get().y);
  const width = useDerivedValue(() => shown.get().width);
  const height = useDerivedValue(() => shown.get().height);

  function showGrid(on: boolean) {
    'worklet';
    const target = on ? 1 : 0;
    grid.set(reduced ? target : withTiming(target, { duration: on ? 140 : 220 }));
  }

  /** 시작한 제스처만 센다. Android의 확대는 시작 없이 끝 알림만 오기도 한다. */
  function begin(which: 'pan' | 'pinch') {
    'worklet';
    if (!panning.get() && !pinching.get()) {
      showGrid(true);
    }
    if (which === 'pan') panning.set(true);
    else pinching.set(true);
  }

  function finish(which: 'pan' | 'pinch') {
    'worklet';
    const started = which === 'pan' ? panning.get() : pinching.get();
    if (!started) return;
    if (which === 'pan') panning.set(false);
    else pinching.set(false);
    if (!panning.get() && !pinching.get()) {
      moving.set(false);
      showGrid(false);
      scheduleOnRN(settle, { centerX: centerX.get(), centerY: centerY.get(), zoom: zoom.get() });
    }
  }

  const pan = usePanGesture({
    maxPointers: 2,
    minDistance: PAN_START_DISTANCE,
    // Android는 기본으로 마지막 손가락만 따라간다. iOS처럼 손가락들의 가운데를 따라가야 핀치 초점과 맞는다.
    averageTouches: true,
    testID: 'crop-pan',
    onBegin: () => {
      'worklet';
      begin('pan');
    },
    onActivate: () => {
      'worklet';
      if (panning.get()) moving.set(true);
    },
    onUpdate: (event) => {
      'worklet';
      // 직전 이후 움직인 만큼만 지금 배율로 나눠 더한다. 확대 중에도 손가락 아래 사진이 따라온다.
      const scale = (frame.width * zoom.get()) / base.width;
      centerX.set(centerX.get() - event.changeX / (size.width * scale));
      centerY.set(centerY.get() - event.changeY / (size.height * scale));
    },
    onFinalize: () => {
      'worklet';
      finish('pan');
    },
  });

  const pinch = usePinchGesture({
    testID: 'crop-pinch',
    onBegin: () => {
      'worklet';
      // 손가락을 하나 뗐다 다시 확대해도 지금 배율에서 이어 간다.
      pinchFrom.set(zoom.get());
      begin('pinch');
    },
    onActivate: () => {
      'worklet';
      // 시작 알림 없이 온 확대는 finish가 moving을 되돌리지 않으니 세우지 않는다.
      if (pinching.get()) moving.set(true);
    },
    onUpdate: (event) => {
      'worklet';
      // 배율이 바뀐 만큼만 두 손가락 가운데를 기준으로 중심을 보정한다. 손가락이 옮겨 간 만큼은 끌기가 더한다.
      const next = zoomAround(
        size,
        ratio,
        frame,
        { centerX: centerX.get(), centerY: centerY.get(), zoom: zoom.get() },
        clampBetween(pinchFrom.get() * event.scale, UNDER_ZOOM, OVER_ZOOM),
        { x: event.focalX, y: event.focalY },
      );
      centerX.set(next.centerX);
      centerY.set(next.centerY);
      zoom.set(next.zoom);
    },
    onFinalize: () => {
      'worklet';
      finish('pinch');
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    runOnJS: true,
    onActivate: () => {
      void Haptics.selectionAsync().catch(() => {});
      settle({ centerX: centerX.get(), centerY: centerY.get(), zoom: 1 });
    },
  });

  const hold = useLongPressGesture({
    minDuration: 280,
    maxDistance: HOLD_MAX_DISTANCE,
    // 기본값(true)이면 틀 밖으로 끌 때 손을 떼기 전에 취소돼 비교 보기가 꺼진다.
    shouldCancelWhenOutside: false,
    runOnJS: true,
    testID: 'crop-hold',
    onActivate: () => {
      // 끌기·확대가 이미 시작됐으면 비교 보기를 켜지 않는다.
      if (moving.get()) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setComparing(true);
    },
    onFinalize: () => setComparing(false),
  });

  const gesture = useSimultaneousGestures(pan, pinch, doubleTap, hold);
  const gridStyle = useAnimatedStyle(() => ({ opacity: grid.get() * 0.7 }));
  const clip = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  const applied = comparing ? null : matrix;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* 기본값 p3면 행렬이 P3 값에 걸린다. 미리보기 판(sRGB 값)을 그대로 그려 저장(`writeSrgbJpeg`)과 같은 값에 건다. */}
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none" colorSpace="srgb">
        {image ? (
          <Image image={image} x={x} y={y} width={width} height={height} fit="fill">
            {applied ? <ColorMatrix matrix={applied} /> : null}
          </Image>
        ) : null}
        <Group clip={clip} invertClip>
          <Rect
            x={0}
            y={0}
            width={stage.width}
            height={stage.height}
            color={colors.photoShade}
            opacity={SHADE_OPACITY}
          />
        </Group>
      </Canvas>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          accessibilityHint="끌어서 옮기고 두 손가락으로 확대해요. 두 번 탭하면 확대를 풀어요."
          style={[
            styles.frame,
            // RN 스타일은 x·y를 모르므로 Skia 좌표(frame)를 left·top으로 옮긴다. 그림자 clip과 같은 자리다.
            { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
            { borderColor: colors.onPhoto, borderRadius: radius.input / 3 },
          ]}
        >
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, gridStyle]}>
            <View style={[styles.lineV, { left: '33.33%', backgroundColor: colors.onPhoto }]} />
            <View style={[styles.lineV, { left: '66.66%', backgroundColor: colors.onPhoto }]} />
            <View style={[styles.lineH, { top: '33.33%', backgroundColor: colors.onPhoto }]} />
            <View style={[styles.lineH, { top: '66.66%', backgroundColor: colors.onPhoto }]} />
          </Animated.View>
          {comparing ? (
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(120)}
              exiting={reduced ? undefined : FadeOut.duration(120)}
              style={[styles.badge, { borderRadius: radius.pill }]}
            >
              <View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: colors.photoShade,
                    opacity: SHADE_OPACITY,
                    borderRadius: radius.pill,
                  },
                ]}
              />
              <AppText
                variant="caption"
                accessibilityLiveRegion="polite"
                style={{ color: colors.onPhoto }}
              >
                필터 전
              </AppText>
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', borderWidth: 1.5, overflow: 'hidden' },
  lineV: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  lineH: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
});
