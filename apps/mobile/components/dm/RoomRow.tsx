import { Pressable, StyleSheet, View } from 'react-native';

import { BellSlashIcon } from 'phosphor-react-native/src/icons/BellSlash';
import Animated from 'react-native-reanimated';

import { CountBadge } from '@/components/dm/CountBadge';
import { RoomAvatar } from '@/components/dm/RoomAvatar';
import { AppText } from '@/components/ui/AppText';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { previewText, roomTitle } from '@/lib/dm-messages';
import { formatListTime } from '@/lib/kst';
import type { DmRoomSummaryResponse } from '@/types/api/dm';

const MAX_STAGGER = 8;
const AVATAR_SIZE = 48;

interface RoomRowProps {
  room: DmRoomSummaryResponse;
  myId: number;
  index: number;
  onPress: () => void;
}

/** 대화 목록 한 줄. 카드로 감싸지 않고 줄 사이 여백만 둔다. */
export function RoomRow({ room, myId, index, onPress }: RoomRowProps) {
  const { colors, space } = useTheme();
  const press = usePressScale();
  const title = roomTitle(room, myId);
  const preview = previewText(room.lastMessage, room.type);
  const time = room.lastMessage ? formatListTime(room.lastMessage.createdAt) : '';
  const unread = room.unreadCount > 0;
  const label = [title, preview, time, unread ? `안 읽은 메시지 ${room.unreadCount}개` : '']
    .filter(Boolean)
    .join(', ');

  return (
    <FadeInItem index={Math.min(index, MAX_STAGGER)} style={{ marginBottom: space(2) }}>
      <Animated.View style={press.style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          {...press.handlers}
          style={[styles.row, { gap: space(3), paddingVertical: space(2) }]}
        >
          <RoomAvatar members={room.members} type={room.type} size={AVATAR_SIZE} />
          <View style={styles.body}>
            <View style={[styles.line, { gap: space(2) }]}>
              <View style={[styles.line, styles.fill, { gap: space(1) }]}>
                <AppText variant="label" numberOfLines={1} style={styles.shrink}>
                  {title}
                </AppText>
                {room.muted ? (
                  <BellSlashIcon size={16} color={colors.textMuted} weight="bold" />
                ) : null}
              </View>
              <AppText variant="caption" tone="muted">
                {time}
              </AppText>
            </View>
            <View style={[styles.line, { gap: space(2) }]}>
              <AppText numberOfLines={1} tone={unread ? 'default' : 'muted'} style={styles.fill}>
                {preview}
              </AppText>
              <CountBadge count={room.unreadCount} />
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </FadeInItem>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
});
