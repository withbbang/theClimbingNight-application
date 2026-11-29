import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { CropIcon } from 'phosphor-react-native/src/icons/Crop';
import Animated, {
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';

export const CROP_RESET_MESSAGE = '첫 장이 바뀌어 자르기를 다시 맞췄어요';

/** 첫 장이 바뀌어 모든 사진의 자르기를 처음으로 돌렸다는 짧은 안내. 자르기 아이콘이 한 번 돌아 제자리에 맞춰진다. */
export function CropResetNotice() {
  const { colors, motion, radius, space } = useTheme();
  const reduced = useReducedMotion();
  const turn = useSharedValue(reduced ? 0 : -90);

  useEffect(() => {
    if (reduced) {
      turn.set(0);
      return;
    }
    turn.set(
      withDelay(140, withSequence(withTiming(-90, { duration: 0 }), withSpring(0, motion.spring))),
    );
  }, [motion.spring, reduced, turn]);

  const icon = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));

  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : FadeInDown.springify().damping(motion.spring.damping).stiffness(motion.spring.stiffness)
      }
      exiting={reduced ? undefined : FadeOut.duration(160)}
      style={[
        styles.row,
        {
          gap: space(3),
          paddingVertical: space(3),
          paddingHorizontal: space(4),
          borderRadius: radius.input,
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.mark, { backgroundColor: colors.accent }]}>
        <Animated.View style={icon}>
          <CropIcon size={16} color={colors.onAccent} weight="bold" />
        </Animated.View>
      </View>
      <AppText style={styles.text} accessibilityLiveRegion="polite">
        {CROP_RESET_MESSAGE}
      </AppText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  mark: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    // 홀드 모양.
    borderTopLeftRadius: 14,
    borderTopRightRadius: 10,
    borderBottomRightRadius: 15,
    borderBottomLeftRadius: 11,
  },
  text: { flex: 1 },
});
