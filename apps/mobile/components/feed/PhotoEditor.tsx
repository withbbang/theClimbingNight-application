import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import * as Haptics from 'expo-haptics';

import { useImage } from '@shopify/react-native-skia';
import { CaretLeftIcon } from 'phosphor-react-native/src/icons/CaretLeft';
import { CaretRightIcon } from 'phosphor-react-native/src/icons/CaretRight';
import { XIcon } from 'phosphor-react-native/src/icons/X';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CropFrame, type FrameRect } from '@/components/feed/CropFrame';
import { FilterStrip } from '@/components/feed/FilterStrip';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Segments } from '@/components/ui/Segments';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { ratioChoices, resolveRatio, type RatioChoice } from '@/lib/media-ratio';
import type { Crop, Size } from '@/lib/photo-crop';
import { filterMatrix, type FilterChoice } from '@/lib/photo-filters';
import { setRatio, type PhotoDraft } from '@/lib/post-draft';

export interface PhotoEditorProps {
  visible: boolean;
  /** 사진만, 순서대로. */
  photos: PhotoDraft[];
  ratio: RatioChoice;
  firstIsVideo: boolean;
  /** "원본" 비율을 계산할 첫 항목 크기. */
  firstSize: Size | undefined;
  /** 처음 보일 사진. */
  startId: string;
  onDone: (photos: PhotoDraft[], ratio: RatioChoice) => void;
  onCancel: () => void;
}

const RATIO_LABELS: Record<RatioChoice, string> = { original: '원본', '1:1': '1:1', '4:5': '4:5' };
const ALL_RATIOS: RatioChoice[] = ['original', '1:1', '4:5'];
const STAGE_GUTTER = 16;
const SWIPE_DISTANCE = 48;
const APPLIED_MS = 1800;

/** 틀을 무대 안에 가장 크게, 가운데에 둔다. */
function fitFrame(stage: Size, ratio: number): FrameRect {
  const maxWidth = Math.max(0, stage.width - STAGE_GUTTER * 2);
  const maxHeight = Math.max(0, stage.height - STAGE_GUTTER * 2);
  const width = Math.min(maxWidth, maxHeight * ratio);
  const height = width / ratio;
  return { x: (stage.width - width) / 2, y: (stage.height - height) / 2, width, height };
}

/**
 * 지금 장과 양옆만 Skia 이미지로 들고 있는다. 장 번호를 3으로 나눈 나머지 칸에 넣어,
 * 한 장 넘겨도 이미 읽은 두 장은 그대로 두고 새로 들어온 이웃 한 장만 읽는다.
 */
function useNearbyImages(photos: PhotoDraft[], index: number) {
  const uris = [0, 1, 2].map((slot) => {
    const near = [index - 1, index, index + 1].find(
      (at) => at >= 0 && at < photos.length && at % 3 === slot,
    );
    return near === undefined ? null : photos[near].source.previewUri;
  });
  const images = [useImage(uris[0]), useImage(uris[1]), useImage(uris[2])];
  return index >= 0 ? images[index % 3] : null;
}

function IconButton({
  label,
  onPress,
  disabled = false,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const press = usePressScale(0.88);
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={6}
        onPress={onPress}
        {...press.handlers}
        style={[styles.icon, disabled ? styles.dimmed : null]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** 장 표시 점. 지금 장은 노란 홀드가 되어 커진다. */
function Dot({
  index,
  current,
  onPress,
}: {
  index: number;
  current: boolean;
  onPress: () => void;
}) {
  const { colors, motion } = useTheme();
  const reduced = useReducedMotion();
  const on = useSharedValue(current ? 1 : 0);

  useEffect(() => {
    const target = current ? 1 : 0;
    on.set(reduced ? target : withSpring(target, motion.spring));
  }, [current, motion.spring, on, reduced]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 0.75 + 0.55 * on.get() }, { rotate: `${on.get() * 45}deg` }],
  }));
  const fill = useAnimatedStyle(() => ({ opacity: on.get() }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${index + 1}번째 사진`}
      accessibilityState={{ selected: current }}
      hitSlop={8}
      onPress={onPress}
      style={styles.dotHit}
    >
      <Animated.View style={[styles.dot, { backgroundColor: colors.holdOff }, style]}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.accent }, fill]}
        />
      </Animated.View>
    </Pressable>
  );
}

type BodyProps = Omit<PhotoEditorProps, 'visible'>;

/** 열 때마다 새로 마운트되어 받은 사진의 사본에서 편집을 시작한다. */
function EditorBody({
  photos: initial,
  ratio: initialRatio,
  firstIsVideo,
  firstSize,
  startId,
  onDone,
  onCancel,
}: BodyProps) {
  const { colors, motion, radius, space } = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const donePress = usePressScale(0.94);
  const [photos, setPhotos] = useState(initial);
  const [ratio, setRatioChoice] = useState(initialRatio);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      initial.findIndex((p) => p.id === startId),
    ),
  );
  const [direction, setDirection] = useState(0);
  const [stage, setStage] = useState<Size>({ width: 0, height: 0 });
  const [applied, setApplied] = useState(false);

  const current = photos[index];
  const image = useNearbyImages(photos, current ? index : -1);
  const allowed = ratioChoices(firstIsVideo);
  const ratioValue = resolveRatio(ratio, firstSize);
  // 강도를 끄는 동안 틀과 색 행렬이 새 객체가 되어 미리보기 계산이 다시 돌지 않게 한다.
  const frame = useMemo(() => fitFrame(stage, ratioValue), [stage, ratioValue]);
  const filter = current?.filter ?? null;
  const matrix = useMemo(() => filterMatrix(filter), [filter]);

  useEffect(() => {
    if (!applied) return undefined;
    const timer = setTimeout(() => setApplied(false), APPLIED_MS);
    return () => clearTimeout(timer);
  }, [applied]);

  function goTo(next: number) {
    if (next < 0 || next >= photos.length || next === index) return;
    void Haptics.selectionAsync().catch(() => {});
    setDirection(next > index ? 1 : -1);
    setIndex(next);
  }

  function updateCurrent(patch: Partial<Pick<PhotoDraft, 'crop' | 'filter'>>) {
    setPhotos((list) => list.map((photo, at) => (at === index ? { ...photo, ...patch } : photo)));
  }

  function pickRatio(next: RatioChoice) {
    if (!allowed.includes(next)) return;
    // 작성 화면과 같은 규칙: 비율을 바꾸면 자르기를 처음으로, 필터는 그대로.
    const result = setRatio({ items: photos, ratio }, next);
    setPhotos(result.items.filter((item): item is PhotoDraft => item.kind === 'photo'));
    setRatioChoice(result.ratio);
  }

  function applyToAll(filter: FilterChoice | null) {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setPhotos((list) => list.map((photo) => ({ ...photo, filter })));
    setApplied(true);
  }

  // 틀 밖 무대에서 좌우로 밀면 장을 넘긴다. 틀 안의 끌기는 자르기가 먼저 받는다.
  const swipe = usePanGesture({
    activeOffsetX: [-24, 24],
    failOffsetY: [-24, 24],
    runOnJS: true,
    onDeactivate: (event) => {
      // 다른 제스처에 밀려 취소됐으면 넘기지 않는다.
      if (event.canceled) return;
      if (event.translationX <= -SWIPE_DISTANCE) goTo(index + 1);
      else if (event.translationX >= SWIPE_DISTANCE) goTo(index - 1);
    },
  });

  if (!current) return null;

  const entering =
    reduced || direction === 0
      ? undefined
      : (direction > 0 ? FadeInRight : FadeInLeft)
          .springify()
          .damping(motion.spring.damping)
          .stiffness(motion.spring.stiffness);

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: insets.bottom + space(3),
        },
      ]}
    >
      <View style={[styles.bar, { paddingHorizontal: space(2) }]}>
        <IconButton label="편집 취소" onPress={onCancel}>
          <XIcon size={24} color={colors.text} weight="bold" />
        </IconButton>
        <Animated.View key={index} entering={reduced ? undefined : FadeInDown.duration(180)}>
          <AppText variant="label" style={styles.count}>
            {`${index + 1}/${photos.length}`}
          </AppText>
        </Animated.View>
        <Animated.View style={donePress.style}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="완료"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onDone(photos, ratio);
            }}
            {...donePress.handlers}
            style={[
              styles.done,
              {
                backgroundColor: colors.accent,
                borderRadius: radius.pill,
                paddingHorizontal: space(4),
              },
            ]}
          >
            <AppText variant="label" tone="onAccent">
              완료
            </AppText>
          </Pressable>
        </Animated.View>
      </View>

      <GestureDetector gesture={swipe}>
        <View
          style={styles.stage}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setStage({ width, height });
          }}
        >
          {stage.width > 0 && frame.width > 0 ? (
            <Animated.View key={current.id} entering={entering} style={StyleSheet.absoluteFill}>
              <CropFrame
                image={image}
                size={current.source}
                ratio={ratioValue}
                crop={current.crop}
                matrix={matrix}
                stage={stage}
                frame={frame}
                label={`${index + 1}번째 사진 자르기`}
                onChange={(crop: Crop) => updateCurrent({ crop })}
              />
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>

      {photos.length > 1 ? (
        <View style={[styles.pager, { gap: space(2) }]}>
          <IconButton label="이전 사진" disabled={index === 0} onPress={() => goTo(index - 1)}>
            <CaretLeftIcon size={20} color={colors.text} weight="bold" />
          </IconButton>
          <View style={styles.dots}>
            {photos.map((photo, at) => (
              <Dot key={photo.id} index={at} current={at === index} onPress={() => goTo(at)} />
            ))}
          </View>
          <IconButton
            label="다음 사진"
            disabled={index === photos.length - 1}
            onPress={() => goTo(index + 1)}
          >
            <CaretRightIcon size={20} color={colors.text} weight="bold" />
          </IconButton>
        </View>
      ) : null}

      <View style={{ gap: space(3), paddingTop: space(2) }}>
        <View style={{ paddingHorizontal: space(4), gap: space(1.5) }}>
          <Segments
            options={ALL_RATIOS.map((value) => ({
              value,
              label: RATIO_LABELS[value],
              disabled: !allowed.includes(value),
            }))}
            value={ratio}
            onChange={pickRatio}
          />
          {firstIsVideo ? (
            <AppText variant="caption" tone="muted">
              첫 장이 영상이면 원본 비율만 쓸 수 있어요
            </AppText>
          ) : null}
        </View>

        <FilterStrip
          image={image}
          filter={current.filter}
          onChange={(filter) => updateCurrent({ filter })}
        />

        {photos.length > 1 ? (
          <View style={{ paddingHorizontal: space(4), gap: space(1) }}>
            <Button
              label="모든 사진에 적용"
              variant="secondary"
              onPress={() => applyToAll(current.filter)}
            />
            <View style={styles.appliedSlot}>
              {applied ? (
                <Animated.View
                  entering={reduced ? undefined : FadeIn.duration(160)}
                  exiting={reduced ? undefined : FadeOut.duration(160)}
                >
                  <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                    모든 사진에 같은 필터를 넣었어요
                  </AppText>
                </Animated.View>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** 작성 화면에서 여는 전체 화면 사진 편집. 편집은 사본에서 하고 완료를 눌러야 돌려준다. */
export function PhotoEditor({ visible, ...body }: PhotoEditorProps) {
  // iOS 모달은 닫히는 slide 동안 자식을 계속 그리므로 본문을 onDismiss까지 두고, 그 뒤에 내려 Skia 이미지를 놓는다.
  // Android 모달은 닫는 즉시 자식을 내리고 onDismiss가 없다(RN Modal 구현). 다시 열면 열쇠를 바꿔 새로 시작한다.
  const [mounted, setMounted] = useState(visible);
  const [session, setSession] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setMounted(true);
      setSession((count) => count + 1);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={body.onCancel}
      onDismiss={() => {
        if (!visible) setMounted(false);
      }}
      testID="photo-editor"
    >
      {/* 모달은 앱 뿌리 밖에 그려지므로 제스처 뿌리를 따로 둔다. 닫히는 동안에는 누를 수 없다. */}
      <GestureHandlerRootView style={styles.root} pointerEvents={visible ? 'auto' : 'none'}>
        {mounted ? <EditorBody key={session} {...body} /> : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dimmed: { opacity: 0.35 },
  count: { fontVariant: ['tabular-nums'] },
  done: { minHeight: 44, justifyContent: 'center' },
  stage: { flex: 1, overflow: 'hidden' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center' },
  dotHit: { width: 22, height: 32, alignItems: 'center', justifyContent: 'center' },
  dot: {
    width: 9,
    height: 9,
    overflow: 'hidden',
    // 홀드 모양.
    borderTopLeftRadius: 5,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 5,
    borderBottomLeftRadius: 4,
  },
  appliedSlot: { minHeight: 19, alignItems: 'center' },
});
