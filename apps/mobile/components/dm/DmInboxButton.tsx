import { Pressable, StyleSheet, View } from 'react-native';

import { useRouter } from 'expo-router';

import { ChatCircleIcon } from 'phosphor-react-native/src/icons/ChatCircle';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { CountBadge } from '@/components/dm/CountBadge';
import { dmKeys, useDmUnreadCount } from '@/hooks/use-dm';
import { useDmPolling } from '@/hooks/use-dm-polling';
import { usePressScale } from '@/hooks/use-press-scale';
import { useRole } from '@/hooks/use-role';
import { useTheme } from '@/hooks/use-theme';

const KEYS = [dmKeys.unreadCount];

/** 탭 화면 머리의 메시지 버튼. 로그인한 회원에게만 보이고, 안 읽은 수가 홀드 배지로 붙는다. */
export function DmInboxButton() {
  const role = useRole();
  const signedIn = role !== null;
  const router = useRouter();
  const { colors, motion } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale(0.9);
  const { data } = useDmUnreadCount(signedIn);
  useDmPolling(KEYS, signedIn);

  if (!signedIn) {
    return null;
  }
  const count = data?.count ?? 0;
  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : ZoomIn.springify().damping(motion.spring.damping).stiffness(motion.spring.stiffness)
      }
      style={press.style}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? `메시지, 안 읽은 메시지 ${count}개` : '메시지'}
        hitSlop={8}
        onPress={() => router.push('/dm')}
        {...press.handlers}
        style={[styles.button, { backgroundColor: colors.surface }]}
      >
        <ChatCircleIcon size={24} color={colors.text} weight="bold" />
      </Pressable>
      {/* 수는 버튼 이름에 들어 있어 배지는 화면 읽기에서 뺀다. */}
      <View
        style={styles.badge}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <CountBadge count={count} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    // NewPostButton과 같은 홀드 모양.
    borderTopLeftRadius: 20,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 22,
    borderBottomLeftRadius: 16,
  },
  badge: { position: 'absolute', top: -6, right: -6 },
});
