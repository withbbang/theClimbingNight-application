import { useEffect, type ReactNode } from 'react';
import { Pressable } from 'react-native';

import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';

/** 단체방에서 내가 차단한 사람의 메시지. 펼침 상태는 화면이 메시지별로 들고 있다. 접힌 줄을 누르면 말풍선이 opacity·scale로 펼쳐진다. */
export function BlockedFold({
  open,
  onOpen,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  const { motion, space } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (open) {
      progress.set(reduced ? 1 : withSpring(1, motion.spring));
    }
  }, [motion.spring, open, progress, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, progress.get())),
    transform: [{ scale: 0.94 + 0.06 * progress.get() }],
  }));

  if (open) {
    return <Animated.View style={style}>{children}</Animated.View>;
  }
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="차단한 사용자의 메시지 · 보기"
        onPress={() => onOpen()}
        {...press.handlers}
        style={{ paddingVertical: space(2), paddingHorizontal: space(4) }}
      >
        <AppText variant="caption" tone="muted">
          차단한 사용자의 메시지 · 보기
        </AppText>
      </Pressable>
    </Animated.View>
  );
}
