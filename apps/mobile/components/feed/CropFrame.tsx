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
import { clampCrop, MAX_ZOOM, type Crop, type Size } from '@/lib/photo-crop';

/** 놓기 전에는 틀 밖으로 조금 더 밀리고 당겨진다. 놓으면 `clampCrop`으로 돌아온다. */
const UNDER_ZOOM = 0.85;
const OVER_ZOOM = MAX_ZOOM * 1.15;
const SHADE_OPACITY = 0.62;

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

/** 확대 1배일 때 틀에 들어가는 원본 사각형(원본 픽셀). `photo-crop`의 계산과 같다. */
function baseRect(size: Size, ratio: number): Size {
  return size.width / size.height >= ratio
    ? { width: size.height * ratio, height: size.height }
    : { width: size.width, height: size.width / ratio };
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
  const start = useSharedValue({ centerX: crop.centerX, centerY: crop.centerY, zoom: crop.zoom });
  const touching = useSharedValue(0);
  const grid = useSharedValue(0);
  const base = baseRect(size, ratio);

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

  function begin() {
    'worklet';
    if (touching.get() === 0) {
      start.set({ centerX: centerX.get(), centerY: centerY.get(), zoom: zoom.get() });
      grid.set(withTiming(1, { duration: 140 }));
    }
    touching.set(touching.get() + 1);
  }

  function finish() {
    'worklet';
    touching.set(Math.max(0, touching.get() - 1));
    if (touching.get() === 0) {
      grid.set(withTiming(0, { duration: 220 }));
      scheduleOnRN(settle, { centerX: centerX.get(), centerY: centerY.get(), zoom: zoom.get() });
    }
  }

  const pan = usePanGesture({
    maxPointers: 2,
    onBegin: begin,
    onUpdate: (event) => {
      'worklet';
      // 확대 중에도 손가락이 움직인 만큼 사진이 따라오도록 지금 배율로 나눈다.
      const scale = (frame.width * zoom.get()) / base.width;
      centerX.set(start.get().centerX - event.translationX / (size.width * scale));
      centerY.set(start.get().centerY - event.translationY / (size.height * scale));
    },
    onFinalize: finish,
  });

  const pinch = usePinchGesture({
    onBegin: begin,
    onUpdate: (event) => {
      'worklet';
      zoom.set(clampBetween(start.get().zoom * event.scale, UNDER_ZOOM, OVER_ZOOM));
    },
    onFinalize: finish,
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
    runOnJS: true,
    onActivate: () => {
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
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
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
            frame,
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
