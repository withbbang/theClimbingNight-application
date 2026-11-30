import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { senderName, statusText, systemText } from '@/lib/dm-messages';
import { formatRelative } from '@/lib/kst';
import type { DmAdminMessageResponse, ReportDmMessageResponse } from '@/types/api/dm';

/** 운영진 응답은 지웠거나 가려도 본문이 있다. 상태 문구와 본문을 함께 보인다. */
function MessageLine({
  message,
  reported,
}: {
  message: DmAdminMessageResponse;
  reported: boolean;
}) {
  const { colors, radius, space } = useTheme();
  const status = statusText(message.deleted ? 'DELETED' : message.status);
  const text =
    message.type === 'SYSTEM' && message.system
      ? systemText(message.system)
      : (message.body ?? (message.type === 'IMAGE' ? '사진' : ''));
  const variant = reported ? 'body' : 'caption';
  return (
    <View
      accessible
      accessibilityLabel={[senderName(message.sender), status, text].filter(Boolean).join(', ')}
      style={[
        styles.line,
        reported
          ? {
              borderLeftWidth: 3,
              borderLeftColor: colors.accent,
              paddingLeft: space(3),
            }
          : {
              backgroundColor: colors.holdOff,
              borderRadius: radius.input,
              paddingHorizontal: space(3),
              paddingVertical: space(2),
            },
      ]}
    >
      <AppText variant="caption" tone="muted">
        {`${senderName(message.sender)} · ${formatRelative(message.createdAt)}`}
      </AppText>
      {status ? (
        <AppText variant="caption" tone="danger">
          {status}
        </AppText>
      ) : null}
      {text ? <AppText variant={variant}>{text}</AppText> : null}
    </View>
  );
}

/** DM 신고 대상의 방 종류, 신고된 메시지, 접어 둔 앞뒤 대화. */
export function DmReportContext({ dm }: { dm: ReportDmMessageResponse }) {
  const { colors, space } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const hasContext = dm.before.length + dm.after.length > 0;

  return (
    <View style={{ gap: space(2) }}>
      <AppText variant="caption" tone="muted">
        {dm.roomType === 'DIRECT' ? '1:1' : '단체방'}
      </AppText>
      {open ? dm.before.map((m) => <MessageLine key={m.id} message={m} reported={false} />) : null}
      <MessageLine message={dm.message} reported />
      {open ? dm.after.map((m) => <MessageLine key={m.id} message={m} reported={false} />) : null}
      {hasContext ? (
        <Animated.View entering={reduced ? undefined : FadeIn.duration(240)}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? '앞뒤 대화 접기' : '앞뒤 대화 보기'}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((v) => !v)}
            hitSlop={8}
            style={styles.toggle}
          >
            <AppText variant="caption" style={{ color: colors.accent }}>
              {open ? '앞뒤 대화 접기' : '앞뒤 대화 보기'}
            </AppText>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { gap: 2 },
  toggle: { minHeight: 44, justifyContent: 'center' },
});
