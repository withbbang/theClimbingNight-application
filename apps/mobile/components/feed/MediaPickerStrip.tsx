import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';

import { FilmStripIcon } from 'phosphor-react-native/src/icons/FilmStrip';
import { PlayIcon } from 'phosphor-react-native/src/icons/Play';
import { PlusIcon } from 'phosphor-react-native/src/icons/Plus';
import Animated, {
  LinearTransition,
  useReducedMotion,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { PulseHolds } from '@/components/ui/PulseHolds';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { MAX_VIDEOS } from '@/lib/prepare-video';
import type { MediaDraft } from '@/lib/post-draft';
import { formatDuration, spokenDuration } from '@/lib/video-duration';

const TILE = 104;

/** 영상 칸의 바탕. 포스터를 만들지 못했으면 필름 아이콘을 둔다. */
function VideoFace({ posterUri, durationMs }: { posterUri: string | null; durationMs: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <>
      {posterUri ? (
        <Image
          source={{ uri: posterUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={reduced ? null : 180}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.fallback]}>
          <FilmStripIcon size={30} color={colors.textMuted} weight="duotone" />
        </View>
      )}
      {/* 사진 위에서도 읽히게 옅은 어둠을 깐다. */}
      <View style={styles.duration}>
        <View style={[styles.durationShade, { backgroundColor: colors.photoShade }]} />
        <PlayIcon size={10} color={colors.onPhoto} weight="fill" />
        <AppText variant="caption" style={[styles.durationText, { color: colors.onPhoto }]}>
          {formatDuration(durationMs)}
        </AppText>
      </View>
    </>
  );
}

/** 아직 줄이는 중인 영상 칸. 홀드가 차례로 짚는다. */
function PendingFace() {
  const { colors } = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.fallback]}>
      <PulseHolds color={colors.textMuted} />
    </View>
  );
}

function tileLabel(item: MediaDraft, index: number) {
  if (item.kind === 'video') {
    return `${index + 1}번째 영상, ${spokenDuration(item.video.durationMs)}`;
  }
  if (item.kind === 'pending-video') {
    return `${index + 1}번째 영상, 준비 중`;
  }
  return `${index + 1}번째 사진`;
}

interface TileProps {
  item: MediaDraft;
  index: number;
  /** 올리는 중이거나 준비·처리 중이라 빼거나 편집할 수 없다. */
  locked: boolean;
  onRemove: () => void;
  onEdit: () => void;
}

/**
 * 고른 사진·영상 하나. 사진은 눌러 편집하고, 길게 누르면 빠지며 줄어들고 뒤의 칸이 자리를 메운다.
 * 처리한 사진은 처리 결과를, 처리 전에는 미리보기를 가운데 기준으로 채워 보인다.
 */
function Tile({ item, index, locked, onRemove, onEdit }: TileProps) {
  const { colors, motion, radius } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale(0.92);
  const photo = item.kind === 'photo';
  // 대기 영상은 준비가 끝나야 뺄 수 있다(그동안은 늘 잠겨 있다).
  const removable = !locked && item.kind !== 'pending-video';

  function remove() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onRemove();
  }

  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : ZoomIn.springify()
              .damping(motion.spring.damping)
              .stiffness(motion.spring.stiffness)
              .delay(index * 50)
      }
      exiting={reduced ? undefined : ZoomOut.duration(160)}
      layout={
        reduced
          ? undefined
          : LinearTransition.springify()
              .damping(motion.spring.damping)
              .stiffness(motion.spring.stiffness)
      }
    >
      <Animated.View style={press.style}>
        <Pressable
          accessibilityRole={photo ? 'button' : 'image'}
          accessibilityLabel={tileLabel(item, index)}
          accessibilityHint={
            !removable ? undefined : photo ? '누르면 편집합니다. 길게 누르면 뺍니다.' : '길게 누르면 뺍니다.'
          }
          accessibilityState={photo ? { disabled: locked } : undefined}
          accessibilityActions={removable ? [{ name: 'remove', label: '빼기' }] : undefined}
          onAccessibilityAction={(event) => {
            if (removable && event.nativeEvent.actionName === 'remove') {
              remove();
            }
          }}
          disabled={!removable}
          onPress={photo ? onEdit : undefined}
          delayLongPress={350}
          onLongPress={remove}
          {...press.handlers}
          style={[styles.tile, { borderRadius: radius.input, backgroundColor: colors.holdOff }]}
        >
          {item.kind === 'video' ? (
            <VideoFace posterUri={item.video.posterUri} durationMs={item.video.durationMs} />
          ) : item.kind === 'pending-video' ? (
            <PendingFace />
          ) : (
            <Image
              source={{ uri: item.prepared?.uri ?? item.source.previewUri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={reduced ? null : 180}
            />
          )}
          {/* 첫 칸의 비율이 피드 카드의 비율이 되므로 순서를 보여 준다. */}
          <View
            style={[
              styles.badge,
              { backgroundColor: index === 0 ? colors.accent : colors.surface },
            ]}
          >
            <AppText
              variant="caption"
              tone={index === 0 ? 'onAccent' : 'default'}
              style={styles.badgeText}
            >
              {index + 1}
            </AppText>
          </View>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

interface MediaPickerStripProps {
  items: MediaDraft[];
  max: number;
  /** 고른 사진·영상을 준비하거나 사진을 처리하는 중. 고르기·빼기·편집을 막는다. */
  preparing: boolean;
  /** 올리는 동안에는 고르거나 뺄 수 없다. */
  locked: boolean;
  onPick: () => void;
  onRemove: (id: string) => void;
  onEdit: (id: string) => void;
}

/** 고른 사진·영상 미리보기 줄. 끝의 칸을 눌러 더 고른다. */
export function MediaPickerStrip({
  items,
  max,
  preparing,
  locked,
  onPick,
  onRemove,
  onEdit,
}: MediaPickerStripProps) {
  const { colors, radius, space } = useTheme();
  const press = usePressScale(0.94);
  const empty = items.length === 0;
  const canPick = items.length < max && !locked;

  return (
    <View style={{ gap: space(2) }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space(2) }}
      >
        {items.map((item, index) => (
          <Tile
            key={item.id}
            item={item}
            index={index}
            locked={locked || preparing}
            onRemove={() => onRemove(item.id)}
            onEdit={() => onEdit(item.id)}
          />
        ))}
        {canPick || preparing ? (
          <Animated.View style={press.style}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="사진·영상 고르기"
              accessibilityState={{ disabled: preparing, busy: preparing }}
              disabled={preparing}
              onPress={onPick}
              {...press.handlers}
              style={[
                styles.tile,
                styles.add,
                empty ? styles.addWide : null,
                { borderRadius: radius.input, borderColor: colors.border, gap: space(1) },
              ]}
            >
              {preparing ? (
                <PulseHolds color={colors.text} />
              ) : (
                <>
                  <PlusIcon size={26} color={colors.text} weight="bold" />
                  <AppText variant="caption">{empty ? '사진·영상 고르기' : '더 고르기'}</AppText>
                </>
              )}
            </Pressable>
          </Animated.View>
        ) : null}
      </ScrollView>
      <AppText variant="caption" tone="muted">
        {empty
          ? `${max}개까지 고를 수 있어요. 영상은 3분 이하로 ${MAX_VIDEOS}개까지예요.`
          : `${items.length}/${max}개. 사진을 누르면 편집하고, 길게 누르면 뺄 수 있어요.`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: TILE, height: TILE, overflow: 'hidden' },
  add: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed' },
  addWide: { width: TILE * 2 + 8 },
  badge: {
    position: 'absolute',
    top: 6,
    left: 6,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    // 홀드 모양.
    borderTopLeftRadius: 11,
    borderTopRightRadius: 8,
    borderBottomRightRadius: 12,
    borderBottomLeftRadius: 9,
  },
  badgeText: { fontFamily: 'Pretendard-ExtraBold' },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  duration: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    height: 20,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    overflow: 'hidden',
    borderRadius: 6,
  },
  durationShade: { ...StyleSheet.absoluteFill, opacity: 0.62 },
  durationText: {
    fontFamily: 'Pretendard-ExtraBold',
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
});
