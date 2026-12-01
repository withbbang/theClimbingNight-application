import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';

import { DmPhoto } from '@/components/dm/DmPhoto';
import { PhotoViewer } from '@/components/dm/PhotoViewer';
import { AppText } from '@/components/ui/AppText';
import { useReportDmImageRefresh } from '@/hooks/use-moderation';
import { useTheme } from '@/hooks/use-theme';
import { senderName, statusText, systemText } from '@/lib/dm-messages';
import { formatRelative } from '@/lib/kst';
import type {
  DmAdminMessageResponse,
  DmImageResponse,
  ReportDmMessageResponse,
} from '@/types/api/dm';

const THUMB = 64;

/** 크게 보는 사진과 그 메시지. 주소가 만료되면 메시지로 새 사진 정보를 찾는다. */
interface Viewing {
  image: DmImageResponse;
  messageId: number;
}

/** 운영진 응답은 지웠거나 가려도 본문이 있다. 상태 문구와 본문을 함께 보인다. */
function MessageLine({
  message,
  reported,
  onOpenImage,
  refresh,
}: {
  message: DmAdminMessageResponse;
  reported: boolean;
  onOpenImage: (viewing: Viewing) => void;
  refresh: (messageId: number) => Promise<DmImageResponse | null>;
}) {
  const { colors, radius, space } = useTheme();
  const status = statusText(message.deleted ? 'DELETED' : message.status);
  const text =
    message.type === 'SYSTEM' && message.system
      ? systemText(message.system)
      : (message.body ?? (message.type === 'IMAGE' && !message.image ? '사진을 보냈어요' : ''));
  const image = message.type === 'IMAGE' ? message.image : null;
  const variant = reported ? 'body' : 'caption';
  const label = [senderName(message.sender), status, text].filter(Boolean).join(', ');
  return (
    <View
      // 사진이 있으면 썸네일 버튼을 낭독기가 따로 찾아야 해서 줄 전체를 한 덩어리로 묶지 않는다.
      accessible={!image}
      accessibilityLabel={image ? undefined : label}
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
      {image ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${senderName(message.sender)}의 사진 크게 보기`}
          onPress={() => onOpenImage({ image, messageId: message.id })}
          style={{ marginTop: space(1) }}
        >
          <DmPhoto
            image={image}
            size="small"
            refresh={() => refresh(message.id)}
            style={{ width: THUMB, height: THUMB, borderRadius: radius.input }}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

/** DM 신고 대상의 방 종류, 신고된 메시지, 접어 둔 앞뒤 대화. */
export function DmReportContext({ dm }: { dm: ReportDmMessageResponse }) {
  const { colors, space } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const refresh = useReportDmImageRefresh();
  const hasContext = dm.before.length + dm.after.length > 0;

  return (
    <View style={{ gap: space(2) }}>
      <AppText variant="caption" tone="muted">
        {dm.roomType === 'DIRECT' ? '1:1' : '단체방'}
      </AppText>
      {open
        ? dm.before.map((m) => (
            <MessageLine
              key={m.id}
              message={m}
              reported={false}
              onOpenImage={setViewing}
              refresh={refresh}
            />
          ))
        : null}
      <MessageLine message={dm.message} reported onOpenImage={setViewing} refresh={refresh} />
      {open
        ? dm.after.map((m) => (
            <MessageLine
              key={m.id}
              message={m}
              reported={false}
              onOpenImage={setViewing}
              refresh={refresh}
            />
          ))
        : null}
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
      <PhotoViewer
        image={viewing?.image ?? null}
        onClose={() => setViewing(null)}
        refresh={viewing ? () => refresh(viewing.messageId) : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { gap: 2 },
  toggle: { minHeight: 44, justifyContent: 'center' },
});
