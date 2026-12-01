import { Modal, Pressable, StyleSheet, View } from 'react-native';

import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import { XIcon } from 'phosphor-react-native/src/icons/X';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { DmPhoto } from '@/components/dm/DmPhoto';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import type { DmImageResponse } from '@/types/api/dm';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
/** 확대 안 된 채 이만큼 아래로 끌고 놓으면 닫힌다. */
const CLOSE_DISTANCE = 120;
/** 끈 거리가 이만큼이면 바탕이 다 걷힌다. */
const FADE_DISTANCE = 400;

function clamp(value: number, min: number, max: number) {
  'worklet';
  return Math.min(max, Math.max(min, value));
}

function CloseButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const press = usePressScale(0.9);
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="닫기"
        hitSlop={8}
        onPress={onPress}
        {...press.handlers}
        style={styles.close}
      >
        <XIcon size={26} color={colors.onPhoto} weight="bold" />
      </Pressable>
    </Animated.View>
  );
}

/** 두 손가락 확대(1~4배), 두 번 탭(1↔2배), 확대 안 된 채 아래로 끌어 닫기. */
function Stage({
  image,
  onClose,
  refresh,
}: {
  image: DmImageResponse;
  onClose: () => void;
  refresh?: () => Promise<DmImageResponse | null>;
}) {
  const { colors, motion } = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const zoom = useSharedValue(1);
  const pinchFrom = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const drag = useSharedValue(0);
  const width = useSharedValue(0);
  const height = useSharedValue(0);

  function to(value: number) {
    'worklet';
    return reduced ? value : withSpring(value, motion.spring);
  }

  /** 확대한 사진이 화면 밖으로 빠져나가지 않게 당겨 둔다. */
  function settlePan(scale: number) {
    'worklet';
    const maxX = (width.get() * (scale - 1)) / 2;
    const maxY = (height.get() * (scale - 1)) / 2;
    x.set(to(clamp(x.get(), -maxX, maxX)));
    y.set(to(clamp(y.get(), -maxY, maxY)));
  }

  const pinch = usePinchGesture({
    onBegin: () => {
      'worklet';
      pinchFrom.set(zoom.get());
    },
    onUpdate: (event) => {
      'worklet';
      zoom.set(clamp(pinchFrom.get() * event.scale, MIN_ZOOM, MAX_ZOOM));
    },
    onFinalize: () => {
      'worklet';
      settlePan(zoom.get());
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      'worklet';
      const next = zoom.get() > MIN_ZOOM ? MIN_ZOOM : 2;
      zoom.set(to(next));
      if (next === MIN_ZOOM) {
        x.set(to(0));
        y.set(to(0));
      }
    },
  });

  const pan = usePanGesture({
    onUpdate: (event) => {
      'worklet';
      if (zoom.get() > MIN_ZOOM) {
        x.set(x.get() + event.changeX);
        y.set(y.get() + event.changeY);
      } else {
        // 확대 안 된 상태에서는 아래로만 끈다.
        drag.set(Math.max(0, drag.get() + event.changeY));
      }
    },
    onFinalize: () => {
      'worklet';
      if (zoom.get() > MIN_ZOOM) {
        settlePan(zoom.get());
        return;
      }
      if (drag.get() > CLOSE_DISTANCE) {
        scheduleOnRN(onClose);
        return;
      }
      drag.set(to(0));
    },
  });

  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: 1 - clamp(drag.get() / FADE_DISTANCE, 0, 1),
  }));
  const photoStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() + drag.get() },
      { scale: zoom.get() * (1 - 0.15 * clamp(drag.get() / FADE_DISTANCE, 0, 1)) },
    ],
  }));

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.photoShade }, backdropStyle]}
      />
      <GestureDetector gesture={gesture}>
        <View
          style={styles.fill}
          accessible
          accessibilityRole="image"
          accessibilityLabel="사진"
          accessibilityHint="두 손가락으로 확대하고 두 번 탭하면 2배로 봐요. 아래로 끌면 닫혀요."
          onLayout={(event) => {
            width.set(event.nativeEvent.layout.width);
            height.set(event.nativeEvent.layout.height);
          }}
        >
          <Animated.View style={[styles.fill, photoStyle]}>
            <DmPhoto
              image={image}
              size="large"
              placeholderSmall
              contentFit="contain"
              refresh={refresh}
              style={[styles.fill, styles.clear]}
            />
          </Animated.View>
        </View>
      </GestureDetector>
      <View style={[styles.bar, { top: insets.top + 4 }]}>
        <CloseButton onPress={onClose} />
      </View>
    </View>
  );
}

/**
 * 사진 전체 화면. 검은 바탕 위에 large를 contain으로 둔다. 안드로이드 뒤로 가기로도 닫힌다.
 * refresh는 주소가 만료됐을 때 새 사진 정보를 받는 법이다(`DmPhoto`와 같다).
 */
export function PhotoViewer({
  image,
  onClose,
  refresh,
}: {
  image: DmImageResponse | null;
  onClose: () => void;
  refresh?: () => Promise<DmImageResponse | null>;
}) {
  const reduced = useReducedMotion();
  if (!image) {
    return null;
  }
  return (
    <Modal
      visible
      animationType={reduced ? 'none' : 'fade'}
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* 모달은 앱 뿌리 밖에 그려지므로 제스처 뿌리를 따로 둔다(PhotoEditor와 같다). */}
      <GestureHandlerRootView style={styles.fill}>
        <Stage key={image.mediaId} image={image} onClose={onClose} refresh={refresh} />
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { backgroundColor: 'transparent' },
  bar: { position: 'absolute', left: 8 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
