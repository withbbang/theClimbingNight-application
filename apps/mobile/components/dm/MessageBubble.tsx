import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ArrowClockwiseIcon } from 'phosphor-react-native/src/icons/ArrowClockwise';
import { EyeSlashIcon } from 'phosphor-react-native/src/icons/EyeSlash';
import { ProhibitIcon } from 'phosphor-react-native/src/icons/Prohibit';
import { TrashIcon } from 'phosphor-react-native/src/icons/Trash';
import { WarningIcon } from 'phosphor-react-native/src/icons/Warning';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { ImageBubble } from '@/components/dm/ImageBubble';
import { AppText } from '@/components/ui/AppText';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { senderName, statusText, type LocalMessage } from '@/lib/dm-messages';
import { formatClock } from '@/lib/kst';
import type { DmImageResponse } from '@/types/api/dm';

const AVATAR_SIZE = 32;
/** 같은 사람 말풍선끼리 붙은 쪽 모서리. 꼬리 대신 쓴다. */
const JOINED_RADIUS = 6;
const RISE = 12;
const MENU_STAGGER_MS = 50;
const ICON_WEIGHT = 'bold';

interface MessageBubbleProps {
  message: LocalMessage;
  mine: boolean;
  /** 단체방·1:1 모두 남의 말풍선 묶음 첫 줄에만 아바타·닉네임을 단다. */
  joinPrev: boolean;
  joinNext: boolean;
  showTime: boolean;
  unread: number;
  /** 새로 들어온 말풍선이면 아래에서 올라온다. 처음 열 때·이전 메시지는 바로 보인다. */
  rise: boolean;
  /** 실패한 말풍선의 메뉴가 펼쳐져 있다. */
  open: boolean;
  onToggle: () => void;
  onRetry: () => void;
  onDiscard: () => void;
  /** 꾹 눌렀을 때. 없으면 메뉴가 없는 말풍선이다. */
  onLongPress?: () => void;
  /** 말풍선 아래에 펼칠 메뉴. */
  menu?: ReactNode;
  /** 게시된 사진을 눌렀을 때. */
  onOpenImage?: (image: DmImageResponse) => void;
}

/** 사진 메시지의 본문 자리 문구. 상태 문구가 있으면 그것을 쓴다. */
function imageText(message: LocalMessage) {
  if (message.local === 'uploading' || message.local === 'processing') {
    return '사진 보내는 중';
  }
  if (message.local === 'failed') {
    return '사진을 보내지 못했어요';
  }
  return '사진을 보냈어요';
}

function bubbleLabel(message: LocalMessage, unread: number) {
  const image = message.type === 'IMAGE';
  const parts = [
    senderName(message.sender),
    statusText(message.status) ?? (image ? imageText(message) : (message.body ?? '')),
    formatClock(message.createdAt),
  ];
  if (unread > 0) {
    parts.push(`안 읽은 ${unread}명`);
  }
  // 사진은 상태가 본문 자리 문구에 이미 들어 있다.
  if (message.local === 'sending') {
    parts.push('보내는 중');
  } else if (message.local === 'failed' && !image) {
    parts.push('보내지 못했어요');
  }
  return parts.join(', ');
}

/** 새 말풍선이 아래에서 12px 올라오며 나타난다. 처음 그릴 때 한 번만 정한다. */
function Rise({ rise, children }: { rise: boolean; children: ReactNode }) {
  const { motion } = useTheme();
  const reduced = useReducedMotion();
  const [enter] = useState(() => rise && !reduced);
  const progress = useSharedValue(enter ? 0 : 1);
  useEffect(() => {
    if (enter) {
      progress.set(withSpring(1, motion.spring));
    }
  }, [enter, motion.spring, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, progress.get())),
    transform: [{ translateY: (1 - progress.get()) * RISE }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * 보내는 중 → 서버가 받은 순간 "홀드가 켜진다". 꺼진 층 위에 켜진 층의 opacity를 올리고,
 * 말풍선이 1.04까지 살짝 커졌다 돌아온다. 처음부터 받은 메시지는 켜진 채로 그린다.
 */
function useLightUp(lit: boolean, sending: boolean) {
  const { motion } = useTheme();
  const reduced = useReducedMotion();
  const on = useSharedValue(lit ? 1 : 0);
  const scale = useSharedValue(1);
  // 보내는 중에는 흐리다. 실패하면 읽을 수 있게 다시 또렷해진다.
  const dim = useSharedValue(sending ? 1 : 0);
  const was = useRef(lit);
  useEffect(() => {
    dim.set(reduced ? (sending ? 1 : 0) : withTiming(sending ? 1 : 0, { duration: 180 }));
  }, [dim, reduced, sending]);
  useEffect(() => {
    const before = was.current;
    was.current = lit;
    if (before === lit) {
      return;
    }
    if (!lit || reduced) {
      on.set(lit ? 1 : 0);
      return;
    }
    on.set(withTiming(1, { duration: 220 }));
    scale.set(withSequence(withSpring(1.04, motion.spring), withSpring(1, motion.spring)));
  }, [lit, motion.spring, on, reduced, scale]);
  const litStyle = useAnimatedStyle(() => ({ opacity: on.get() }));
  const bubbleStyle = useAnimatedStyle(() => ({
    opacity: 1 - 0.4 * dim.get(),
    transform: [{ scale: scale.get() }],
  }));
  return { litStyle, bubbleStyle };
}

/** 실패한 말풍선 아래에 펼쳐지는 메뉴 항목. 위에서부터 차례로 내려앉는다. */
export function MenuItem({ index, children }: { index: number; children: ReactNode }) {
  const { motion } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : FadeInDown.delay(index * MENU_STAGGER_MS)
              .springify()
              .damping(motion.spring.damping)
              .stiffness(motion.spring.stiffness)
      }
    >
      {children}
    </Animated.View>
  );
}

export function MessageBubble({
  message,
  mine,
  joinPrev,
  joinNext,
  showTime,
  unread,
  rise,
  open,
  onToggle,
  onRetry,
  onDiscard,
  onLongPress,
  menu,
  onOpenImage,
}: MessageBubbleProps) {
  const { colors, radius, space } = useTheme();
  const press = usePressScale();
  const status = statusText(message.status);
  const failed = message.local === 'failed';
  const sending = message.local === 'sending';
  // 상태 문구(삭제·확인 중·가림)면 사진 대신 상태 말풍선을 그린다.
  const photo = message.type === 'IMAGE' && !status;
  const posted = photo && !message.local ? message.image : null;
  // 상태 문구(삭제·가림)는 내 것이어도 켜지지 않는다. 사진은 ImageBubble이 따로 켠다.
  const glows = mine && !status && !photo;
  const { litStyle, bubbleStyle } = useLightUp(glows && !message.local, sending);
  const showSender = !mine && !joinPrev;

  // 같은 사람과 붙은 쪽 모서리만 줄인다. 내 것은 오른쪽, 남의 것은 왼쪽이 붙는다.
  const full = radius.card;
  const corners = mine
    ? {
        borderTopLeftRadius: full,
        borderBottomLeftRadius: full,
        borderTopRightRadius: joinPrev ? JOINED_RADIUS : full,
        borderBottomRightRadius: joinNext ? JOINED_RADIUS : full,
      }
    : {
        borderTopRightRadius: full,
        borderBottomRightRadius: full,
        borderTopLeftRadius: joinPrev ? JOINED_RADIUS : full,
        borderBottomLeftRadius: joinNext ? JOINED_RADIUS : full,
      };
  const padding = { paddingHorizontal: space(4), paddingVertical: space(2) + 2 };

  const content = (tone: 'default' | 'onAccent') =>
    status ? (
      <View style={[styles.status, { gap: space(1) }]}>
        {message.status === 'DELETED' ? (
          <ProhibitIcon size={14} color={colors.textMuted} weight={ICON_WEIGHT} />
        ) : (
          <EyeSlashIcon size={14} color={colors.textMuted} weight={ICON_WEIGHT} />
        )}
        <AppText tone="muted">{status}</AppText>
      </View>
    ) : (
      <AppText tone={tone}>{message.body ?? ''}</AppText>
    );

  const bubble = photo ? (
    <Animated.View style={press.style}>
      <ImageBubble message={message} corners={corners} />
    </Animated.View>
  ) : (
    <Animated.View style={press.style}>
      <Animated.View style={bubbleStyle}>
        <View
          style={[
            corners,
            padding,
            styles.bubble,
            {
              backgroundColor: glows ? colors.holdOff : colors.surface,
              borderWidth: failed ? 1.5 : 0,
              borderColor: colors.danger,
            },
          ]}
        >
          {content('default')}
          {glows ? (
            // 켜진 층. 같은 글을 onAccent로 겹쳐 두고 opacity만 올린다.
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                corners,
                padding,
                { backgroundColor: colors.accent },
                litStyle,
              ]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
            >
              {content('onAccent')}
            </Animated.View>
          ) : null}
        </View>
      </Animated.View>
    </Animated.View>
  );

  const label = bubbleLabel(message, unread);
  const meta =
    showTime && !message.local ? (
      <View style={[styles.meta, mine && styles.metaMine, { gap: space(1) }]}>
        {unread > 0 ? (
          <AppText variant="caption" style={styles.unread}>
            {String(unread)}
          </AppText>
        ) : null}
        <AppText variant="caption" tone="muted">
          {formatClock(message.createdAt)}
        </AppText>
      </View>
    ) : unread > 0 ? (
      <View style={[styles.meta, mine && styles.metaMine]}>
        <AppText variant="caption" style={styles.unread}>
          {String(unread)}
        </AppText>
      </View>
    ) : null;

  return (
    <Rise rise={rise}>
      <View
        style={[
          styles.row,
          mine ? styles.rowMine : null,
          { gap: space(2), paddingTop: joinPrev ? 2 : space(2) },
        ]}
      >
        {mine ? null : (
          <View style={{ width: AVATAR_SIZE }}>
            {showSender ? (
              <Avatar
                nickname={senderName(message.sender)}
                imageUrl={message.sender?.avatarUrl}
                size={AVATAR_SIZE}
              />
            ) : null}
          </View>
        )}
        <View style={[styles.column, mine ? styles.columnMine : null]}>
          {showSender ? (
            <AppText variant="caption" tone="muted" style={{ marginBottom: space(1) }}>
              {senderName(message.sender)}
            </AppText>
          ) : null}
          <View style={[styles.line, { gap: space(1) }]}>
            {failed ? <WarningIcon size={18} color={colors.danger} weight={ICON_WEIGHT} /> : null}
            {failed ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ expanded: open }}
                onPress={onToggle}
                onLongPress={onToggle}
                {...press.handlers}
                style={styles.shrink}
              >
                {bubble}
              </Pressable>
            ) : onLongPress || (posted && onOpenImage) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityHint={
                  posted && onLongPress
                    ? '누르면 크게 보고 꾹 누르면 메뉴가 열려요'
                    : posted
                      ? '누르면 크게 봐요'
                      : '꾹 누르면 메뉴가 열려요'
                }
                accessibilityState={onLongPress ? { expanded: open } : undefined}
                onPress={posted && onOpenImage ? () => onOpenImage(posted) : undefined}
                onLongPress={onLongPress}
                accessibilityActions={
                  onLongPress ? [{ name: 'longpress', label: '메시지 메뉴 열기' }] : undefined
                }
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === 'longpress') {
                    onLongPress?.();
                  }
                }}
                {...press.handlers}
                style={styles.shrink}
              >
                {bubble}
              </Pressable>
            ) : (
              <View accessible accessibilityLabel={label} style={styles.shrink}>
                {bubble}
              </View>
            )}
          </View>
          {failed && message.localImage?.errorText ? (
            <AppText variant="caption" tone="danger" style={styles.error}>
              {message.localImage.errorText}
            </AppText>
          ) : null}
          {meta}
          {!failed && open ? menu : null}
          {failed && open ? (
            <View style={[styles.menu, { gap: space(2), marginTop: space(2) }]}>
              <MenuItem index={0}>
                <Button
                  label="다시 보내기"
                  variant="secondary"
                  icon={<ArrowClockwiseIcon size={18} color={colors.text} weight={ICON_WEIGHT} />}
                  onPress={onRetry}
                />
              </MenuItem>
              <MenuItem index={1}>
                <Button
                  label="삭제"
                  variant="text"
                  icon={<TrashIcon size={18} color={colors.text} weight={ICON_WEIGHT} />}
                  onPress={onDiscard}
                />
              </MenuItem>
            </View>
          ) : null}
        </View>
      </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  rowMine: { justifyContent: 'flex-end' },
  column: { maxWidth: '78%', alignItems: 'flex-start' },
  columnMine: { alignItems: 'flex-end' },
  line: { flexDirection: 'row', alignItems: 'center' },
  shrink: { flexShrink: 1 },
  bubble: { overflow: 'hidden' },
  status: { flexDirection: 'row', alignItems: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  metaMine: { justifyContent: 'flex-end' },
  unread: { fontFamily: 'Pretendard-SemiBold' },
  error: { marginTop: 2, textAlign: 'right' },
  menu: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
