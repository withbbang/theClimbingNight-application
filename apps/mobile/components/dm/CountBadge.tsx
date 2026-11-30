import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { badgeText } from '@/lib/dm-messages';

/** 안 읽은 수 배지. 홀드 모양 accent, 숫자가 바뀌면 스프링으로 튄다. 0이면 그리지 않는다. */
export function CountBadge({ count }: { count: number }) {
  const { colors, motion } = useTheme();
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const previous = useRef(count);
  const text = badgeText(count);

  useEffect(() => {
    if (!reduced && previous.current !== count && count > 0) {
      scale.set(0.8);
      scale.set(withSpring(1, motion.spring));
    }
    previous.current = count;
  }, [count, motion.spring, reduced, scale]);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  if (!text) {
    return null;
  }
  return (
    <Animated.View style={[styles.badge, { backgroundColor: colors.accent }, animated]}>
      <AppText variant="caption" tone="onAccent" style={styles.text}>
        {text}
      </AppText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    // 아바타·들어가는 버튼과 같은 홀드 모양.
    borderTopLeftRadius: 9,
    borderTopRightRadius: 7,
    borderBottomRightRadius: 10,
    borderBottomLeftRadius: 8,
  },
  text: { fontFamily: 'Pretendard-ExtraBold', lineHeight: 16 },
});
