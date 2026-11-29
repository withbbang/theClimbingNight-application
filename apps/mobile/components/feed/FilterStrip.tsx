import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import * as Haptics from 'expo-haptics';

import { Canvas, ColorMatrix, Image, type SkImage } from '@shopify/react-native-skia';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeInRight,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { FILTERS, filterMatrix, type FilterChoice } from '@/lib/photo-filters';

const TILE = 68;
const THUMB = 26;
const STEP = 10;
const STAGGER_MS = 35;

/** 필터를 처음 고르면 이 세기로 시작한다. */
export const DEFAULT_STRENGTH = 100;

interface TileProps {
  id: string | null;
  label: string;
  image: SkImage | null;
  selected: boolean;
  index: number;
  onPick: (id: string | null) => void;
}

/** 지금 사진을 작게, 필터를 건 채로 보여 준다. 고르면 노란 테가 차오르고 칸이 살짝 커진다. */
// 강도를 끄는 동안 칸 9개의 캔버스를 다시 그리지 않도록 props가 같으면 건너뛴다.
const Tile = memo(function Tile({ id, label, image, selected, index, onPick }: TileProps) {
  const { colors, motion, radius, space } = useTheme();
  const reduced = useReducedMotion();
  const on = useSharedValue(selected ? 1 : 0);
  const press = useSharedValue(1);
  const matrix = id ? filterMatrix({ id, strength: DEFAULT_STRENGTH }) : null;

  useEffect(() => {
    const target = selected ? 1 : 0;
    on.set(reduced ? target : withSpring(target, motion.spring));
  }, [motion.spring, on, reduced, selected]);

  const face = useAnimatedStyle(() => ({
    transform: [{ scale: press.get() * (0.92 + 0.08 * on.get()) }],
  }));
  const ring = useAnimatedStyle(() => ({
    opacity: on.get(),
    transform: [{ scale: 1.12 - 0.12 * on.get() }],
  }));

  function pressTo(value: number) {
    if (!reduced) {
      press.set(withSpring(value, motion.spring));
    }
  }

  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : FadeInRight.springify()
              .damping(motion.spring.damping)
              .stiffness(motion.spring.stiffness)
              .delay(index * STAGGER_MS)
      }
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        onPress={() => {
          if (!selected) {
            void Haptics.selectionAsync().catch(() => {});
            onPick(id);
          }
        }}
        onPressIn={() => pressTo(0.94)}
        onPressOut={() => pressTo(1)}
        style={{ alignItems: 'center', gap: space(1.5) }}
      >
        <Animated.View style={[styles.tile, face]}>
          <View
            style={[styles.thumb, { borderRadius: radius.input, backgroundColor: colors.holdOff }]}
          >
            {image ? (
              // 편집 화면 미리보기처럼 sRGB 값에 행렬을 건다(`CropFrame` 참고).
              <Canvas style={StyleSheet.absoluteFill} colorSpace="srgb">
                <Image image={image} x={0} y={0} width={TILE} height={TILE} fit="cover">
                  {matrix ? <ColorMatrix matrix={matrix} /> : null}
                </Image>
              </Canvas>
            ) : null}
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              { borderColor: colors.accent, borderRadius: radius.input + 4 },
              ring,
            ]}
          />
        </Animated.View>
        <AppText
          variant="caption"
          tone={selected ? 'default' : 'muted'}
          maxFontSizeMultiplier={1.3}
          style={selected ? styles.selectedLabel : null}
        >
          {label}
        </AppText>
      </Pressable>
    </Animated.View>
  );
});

interface StrengthProps {
  value: number;
  onChange: (value: number) => void;
}

function clampStrength(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** 필터 세기 0~100. 끌거나 누른 자리로 홀드가 따라오고, 화면 낭독기는 10씩 올리고 내린다. */
function StrengthSlider({ value, onChange }: StrengthProps) {
  const { colors, motion, radius, space } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const ratio = useSharedValue(value / 100);
  const held = useSharedValue(0);

  useEffect(() => {
    ratio.set(value / 100);
  }, [ratio, value]);

  function pick(x: number) {
    if (width > 0) {
      const next = clampStrength((x / width) * 100);
      if (next !== value) {
        onChange(next);
      }
    }
  }

  function hold(on: boolean) {
    held.set(reduced ? 0 : withSpring(on ? 1 : 0, motion.spring));
  }

  // 값이 정수로 바뀔 때마다 미리보기를 다시 그리므로 JS에서 받는다.
  const drag = usePanGesture({
    minDistance: 0,
    runOnJS: true,
    onBegin: (event) => {
      hold(true);
      pick(event.x);
    },
    onUpdate: (event) => pick(event.x),
    onFinalize: () => hold(false),
  });

  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: ratio.get() }] }));
  const thumb = useAnimatedStyle(() => ({
    transform: [
      { translateX: ratio.get() * width - THUMB / 2 },
      { scale: 1 + 0.25 * held.get() },
      { rotate: `${ratio.get() * 90}deg` },
    ],
  }));

  return (
    <View style={[styles.strengthRow, { gap: space(3) }]}>
      <AppText variant="caption" tone="muted">
        강도
      </AppText>
      <GestureDetector gesture={drag}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="필터 강도"
          accessibilityValue={{ min: 0, max: 100, now: value, text: `${value}%` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) => {
            const delta = event.nativeEvent.actionName === 'increment' ? STEP : -STEP;
            onChange(clampStrength(value + delta));
          }}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          style={styles.slider}
        >
          <View
            style={[styles.track, { backgroundColor: colors.holdOff, borderRadius: radius.pill }]}
          >
            <Animated.View style={[styles.fill, { backgroundColor: colors.accent }, fill]} />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.handle,
              { backgroundColor: colors.accent, borderColor: colors.onAccent },
              thumb,
            ]}
          />
        </View>
      </GestureDetector>
      <AppText variant="label" style={styles.value} accessible={false}>
        {`${value}%`}
      </AppText>
    </View>
  );
}

const TILES: { id: string | null; label: string }[] = [
  { id: null, label: '없음' },
  ...FILTERS.map((item) => ({ id: item.id, label: item.label })),
];

interface FilterStripProps {
  /** 지금 사진의 미리보기. 칸마다 이 이미지 하나를 필터만 바꿔 그린다. */
  image: SkImage | null;
  filter: FilterChoice | null;
  onChange: (filter: FilterChoice | null) => void;
}

/** "없음"과 필터 칸 줄. 필터를 골랐을 때만 강도 막대가 나온다. */
export function FilterStrip({ image, filter, onChange }: FilterStripProps) {
  const { space } = useTheme();
  const reduced = useReducedMotion();
  // 칸에는 바뀌지 않는 함수를 주고, 누를 때 가장 최근 onChange를 부른다.
  const latest = useRef(onChange);
  useLayoutEffect(() => {
    latest.current = onChange;
  });
  const pick = useCallback((id: string | null) => {
    latest.current(id ? { id, strength: DEFAULT_STRENGTH } : null);
  }, []);

  return (
    <View style={{ gap: space(3) }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space(3), paddingHorizontal: space(4), paddingTop: 6 }}
      >
        {TILES.map((tile, index) => (
          <Tile
            key={tile.id ?? 'none'}
            id={tile.id}
            label={tile.label}
            image={image}
            index={index}
            selected={(filter?.id ?? null) === tile.id}
            onPick={pick}
          />
        ))}
      </ScrollView>
      <View style={[styles.strengthSlot, { paddingHorizontal: space(4) }]}>
        {filter ? (
          <Animated.View entering={reduced ? undefined : FadeInRight.duration(200)}>
            <StrengthSlider
              value={filter.strength}
              onChange={(strength) => onChange({ ...filter, strength })}
            />
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: TILE, height: TILE },
  thumb: { width: TILE, height: TILE, overflow: 'hidden' },
  ring: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2.5 },
  selectedLabel: { fontFamily: 'Pretendard-SemiBold' },
  strengthSlot: { minHeight: 44, justifyContent: 'center' },
  strengthRow: { flexDirection: 'row', alignItems: 'center' },
  slider: { flex: 1, height: 44, justifyContent: 'center' },
  track: { height: 6, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill, transformOrigin: 'left' },
  handle: {
    position: 'absolute',
    left: 0,
    width: THUMB,
    height: THUMB,
    borderWidth: 2,
    // 홀드 모양.
    borderTopLeftRadius: 13,
    borderTopRightRadius: 9,
    borderBottomRightRadius: 14,
    borderBottomLeftRadius: 10,
  },
  value: { width: 52, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
