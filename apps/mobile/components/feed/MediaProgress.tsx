import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';

const TRACK = 8;
const KNOB = 16;

interface MediaProgressProps {
  label: string;
  /** 0~1 */
  ratio: number;
}

/**
 * 압축·올리기 진행 표시. 노란 줄이 차오르고 끝의 홀드가 따라 오른다.
 * 줄은 scaleX, 홀드는 translateX로만 움직인다.
 */
export function MediaProgress({ label, ratio }: MediaProgressProps) {
  const { colors, space } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const clamped = Math.min(1, Math.max(0, ratio));
  const shown = useSharedValue(clamped);

  useEffect(() => {
    shown.set(reduced ? clamped : withTiming(clamped, { duration: 220 }));
  }, [clamped, reduced, shown]);

  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: shown.get() }] }));
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: shown.get() * Math.max(0, width - KNOB) }],
  }));

  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(200)}
      exiting={reduced ? undefined : FadeOut.duration(160)}
      style={{ gap: space(2) }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
    >
      <AppText variant="label" accessibilityLiveRegion="polite">
        {label}
      </AppText>
      <View
        style={styles.rail}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.track, { backgroundColor: colors.holdOff }]}>
          <Animated.View style={[styles.fill, { backgroundColor: colors.accent }, fill]} />
        </View>
        <Animated.View
          style={[styles.knob, { backgroundColor: colors.accent, borderColor: colors.text }, knob]}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rail: { height: KNOB, justifyContent: 'center' },
  track: { height: TRACK, borderRadius: TRACK / 2, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill, transformOrigin: 'left' },
  knob: {
    position: 'absolute',
    left: 0,
    width: KNOB,
    height: KNOB,
    borderWidth: 2,
    // 홀드 모양.
    borderTopLeftRadius: KNOB * 0.5,
    borderTopRightRadius: KNOB * 0.32,
    borderBottomRightRadius: KNOB * 0.55,
    borderBottomLeftRadius: KNOB * 0.42,
  },
});
