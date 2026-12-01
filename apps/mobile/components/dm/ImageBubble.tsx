import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { Image } from 'expo-image';

import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { DmPhoto, PhotoMissing } from '@/components/dm/DmPhoto';
import { useTheme } from '@/hooks/use-theme';
import type { LocalMessage } from '@/lib/dm-messages';

/** 사진 말풍선 폭의 최대. */
const MAX_SIDE = 240;
/** 너무 길쭉한 사진은 이 비율로 잘라 보인다(가로/세로). */
const MIN_RATIO = 0.5;
const MAX_RATIO = 2;
/**
 * 올리기 전 미리보기를 흐리게 하는 정도(Android `blurRadius`). expo-image Android는 Glide가 뷰 크기로 줄여
 * 읽은 뒤 1/4로 더 줄여 흐리므로 화면 기준으로 흐려진다(가우스 σ ≈ 9dp).
 */
const PENDING_BLUR = 14;
/**
 * iOS에서 화면에 보일 흐림 σ(pt). expo-image iOS는 `blurRadius / 2`를 SDWebImage 흐림 반지름으로 넘기고,
 * SDWebImage는 이를 **원본 해상도의 픽셀**에 건다(줄이기 전). 그래서 같은 14가 4000px 사진을 240pt로
 * 줄이면 1px 안팎이 되어 거의 안 보였다. 사진이 줄어드는 비율만큼 키워 Android와 비슷하게 맞춘다.
 */
const IOS_PENDING_BLUR_PT = 9;
const BAR_HEIGHT = 3;
/** 처리 중에 좌우로 흐르는 조각의 폭(말풍선 폭에 대한 비율). */
const FLOW_SEGMENT = 0.35;

type Corners = Pick<
  ViewStyle,
  | 'borderTopLeftRadius'
  | 'borderTopRightRadius'
  | 'borderBottomLeftRadius'
  | 'borderBottomRightRadius'
>;

/** 비율을 0.5~2로 자르고 긴 변을 240에 맞춘다. 크기를 모르면 정사각형이다. */
export function bubbleSize(width: number | undefined, height: number | undefined) {
  const ratio =
    width && height && width > 0 && height > 0
      ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height))
      : 1;
  return ratio >= 1
    ? { width: MAX_SIDE, height: Math.round(MAX_SIDE / ratio) }
    : { width: Math.round(MAX_SIDE * ratio), height: MAX_SIDE };
}

/**
 * 미리보기 흐림 `blurRadius`. Android는 그대로, iOS는 원본 픽셀이 말풍선 1pt에 몇 개 들어가는지(넓이 비로
 * 구해 사진 방향과 무관)를 곱한다. 크기를 모르면 1배로 둔다.
 */
export function pendingBlurRadius(
  os: typeof Platform.OS,
  image: { width: number; height: number },
  bubble: { width: number; height: number },
) {
  if (os !== 'ios') return PENDING_BLUR;
  const pixelsPerPoint =
    image.width > 0 && image.height > 0
      ? Math.max(1, Math.sqrt((image.width * image.height) / (bubble.width * bubble.height)))
      : 1;
  return Math.round(IOS_PENDING_BLUR_PT * 2 * pixelsPerPoint);
}

/** 올리는 동안은 진행률만큼 차고, 처리 중이면 짧은 조각이 좌우로 흐른다. 동작 줄이기면 꽉 찬 막대로 둔다. */
function ProgressBar({
  progress,
  processing,
  width,
}: {
  progress: number;
  processing: boolean;
  width: number;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(reduced ? 1 : progress);
  const flow = useSharedValue(0);

  useEffect(() => {
    fill.set(reduced ? 1 : withTiming(progress, { duration: 200 }));
  }, [fill, progress, reduced]);

  useEffect(() => {
    if (!processing || reduced) {
      cancelAnimation(flow);
      flow.set(0);
      return;
    }
    flow.set(0);
    flow.set(withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1));
    return () => cancelAnimation(flow);
  }, [flow, processing, reduced]);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }));
  const segment = width * FLOW_SEGMENT;
  const flowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -segment + flow.get() * (width + segment) }],
  }));

  return (
    <View pointerEvents="none" style={[styles.bar, { height: BAR_HEIGHT }]}>
      {processing && !reduced ? (
        <Animated.View
          style={[
            { width: segment, height: BAR_HEIGHT, backgroundColor: colors.accent },
            flowStyle,
          ]}
        />
      ) : (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.fromLeft,
            { backgroundColor: colors.accent },
            processing ? null : fillStyle,
          ]}
        />
      )}
    </View>
  );
}

/**
 * 서버가 사진을 게시한 순간 "홀드가 켜진다". 말풍선이 1.04까지 커졌다 돌아오고 accent 테두리가 켜졌다 꺼진다.
 * 처음부터 서버 메시지였던 사진은 그대로 둔다.
 */
function useLightUp(posted: boolean) {
  const { motion } = useTheme();
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const ring = useSharedValue(0);
  const was = useRef(posted);
  useEffect(() => {
    const before = was.current;
    was.current = posted;
    if (before || !posted || reduced) {
      return;
    }
    scale.set(withSequence(withSpring(1.04, motion.spring), withSpring(1, motion.spring)));
    ring.set(withSequence(withTiming(1, { duration: 180 }), withTiming(0, { duration: 520 })));
  }, [motion.spring, posted, reduced, ring, scale]);
  const bubbleStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: ring.get() }));
  return { bubbleStyle, ringStyle };
}

/**
 * 사진 말풍선의 그림. 누르기·메뉴는 감싸는 `MessageBubble`이 맡는다.
 * 보내는 중이면 고른 사진을 흐리게 깔고 진행 막대를, 실패면 danger 테두리를, 게시되면 서버 사진을 그린다.
 */
export function ImageBubble({ message, corners }: { message: LocalMessage; corners: Corners }) {
  const { colors } = useTheme();
  const local = message.localImage && message.local ? message.localImage : null;
  const pending = message.local === 'uploading' || message.local === 'processing';
  const failed = message.local === 'failed';
  const { bubbleStyle, ringStyle } = useLightUp(!message.local);
  const size = bubbleSize(
    message.image?.width ?? local?.width,
    message.image?.height ?? local?.height,
  );

  let photo;
  if (local) {
    photo = (
      <Image
        source={{ uri: local.uri }}
        blurRadius={pendingBlurRadius(
          Platform.OS,
          {
            width: local.previewWidth ?? local.width,
            height: local.previewHeight ?? local.height,
          },
          size,
        )}
        contentFit="cover"
        transition={0}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.holdOff }]}
      />
    );
  } else if (message.image) {
    photo = (
      <DmPhoto
        image={message.image}
        size="large"
        placeholderSmall
        style={StyleSheet.absoluteFill}
      />
    );
  } else {
    photo = <PhotoMissing size="large" style={StyleSheet.absoluteFill} />;
  }

  return (
    <Animated.View style={bubbleStyle}>
      <View style={[corners, styles.frame, size]}>
        {photo}
        {pending && local ? (
          <ProgressBar
            progress={local.progress}
            processing={message.local === 'processing'}
            width={size.width}
          />
        ) : null}
        {failed ? (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, corners, styles.edge, { borderColor: colors.danger }]}
          />
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            corners,
            styles.ring,
            { borderColor: colors.accent },
            ringStyle,
          ]}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  fromLeft: { transformOrigin: 'left' },
  edge: { borderWidth: 1.5 },
  ring: { borderWidth: 2 },
});
