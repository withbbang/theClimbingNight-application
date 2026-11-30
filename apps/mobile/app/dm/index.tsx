import { Pressable, StyleSheet, View } from 'react-native';

import { useRouter } from 'expo-router';

import { ChatCircleIcon } from 'phosphor-react-native/src/icons/ChatCircle';
import { PlusIcon } from 'phosphor-react-native/src/icons/Plus';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { RoleGate } from '@/components/auth/RoleGate';
import { RoomRow } from '@/components/dm/RoomRow';
import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { FloatingIcon } from '@/components/ui/FloatingIcon';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { Screen } from '@/components/ui/Screen';
import { dmKeys, useDmRooms } from '@/hooks/use-dm';
import { useDmPolling } from '@/hooks/use-dm-polling';
import { usePressScale } from '@/hooks/use-press-scale';
import { useSession } from '@/hooks/use-session';
import { useTheme } from '@/hooks/use-theme';

const KEYS = [dmKeys.rooms, dmKeys.unreadCount];
const NEW_CONVERSATION = '/dm/new';
// 새 메시지가 온 방은 맨 위로 올라온다. 보던 줄을 붙잡으면 맨 위를 보던 중에 그 방이 화면 위로 숨는다.
const KEEP_TOP = { disabled: true };

function NewConversationButton() {
  const router = useRouter();
  const { colors, motion } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale(0.9);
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
        accessibilityLabel="새 대화 시작"
        hitSlop={8}
        onPress={() => router.push(NEW_CONVERSATION)}
        {...press.handlers}
        style={[styles.add, { backgroundColor: colors.accent }]}
      >
        <PlusIcon size={24} color={colors.onAccent} weight="bold" />
      </Pressable>
    </Animated.View>
  );
}

function RoomList() {
  const router = useRouter();
  const session = useSession();
  const query = useDmRooms();
  useDmPolling(KEYS);
  const myId = session.status === 'authenticated' ? session.tokens.user.id : 0;

  return (
    <PagedList
      query={query}
      label="대화 목록"
      keyOf={(room) => room.id}
      maintainVisibleContentPosition={KEEP_TOP}
      renderItem={(room, index) => (
        <RoomRow
          key={room.id}
          room={room}
          myId={myId}
          index={index}
          onPress={() => router.push(`/dm/${room.id}`)}
        />
      )}
      empty={
        <Notice
          illustration={<FloatingIcon icon={ChatCircleIcon} />}
          title="아직 대화가 없어요"
          description="프로필이나 + 버튼에서 대화를 시작할 수 있어요."
          actionLabel="새 대화"
          onAction={() => router.push(NEW_CONVERSATION)}
        />
      }
    />
  );
}

export default function DmListScreen() {
  const { space } = useTheme();
  return (
    <Screen>
      <View style={[styles.fill, { gap: space(4) }]}>
        <View style={styles.header}>
          <BackButton />
          <AppText variant="display" accessibilityRole="header" style={styles.title}>
            메시지
          </AppText>
          <NewConversationButton />
        </View>
        <RoleGate role="USER" description="로그인하면 대화를 볼 수 있어요.">
          <RoomList />
        </RoleGate>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flex: 1 },
  add: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 22,
    borderBottomLeftRadius: 16,
  },
});
