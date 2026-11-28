import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Image } from 'expo-image';

import {
  GestureDetector,
  useExclusiveGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { useFeedVideo } from '@/components/feed/FeedVideoProvider';
import { HeartBurst } from '@/components/feed/HeartBurst';
import { VideoSlide } from '@/components/feed/VideoSlide';
import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { spokenDuration } from '@/lib/video-duration';
import type { PostMediaResponse } from '@/types/api/post';

/** 세로 1:1.25부터 가로 1.91:1까지. 벗어나면 잘라서 보여 준다. */
const MIN_RATIO = 0.8;
const MAX_RATIO = 1.91;
const DOT = 6;
/**
 * 한 번 탭으로 볼 손가락 이동 한계. Android에서 영상 장을 빠르게 튕겨 스크롤하면 목록이 탭을 취소하지 못해
 * 상세로 넘어갔다. 두 번 탭에는 두지 않는다. 거리를 첫 탭 자리부터 재서, 두 번째 탭이 조금 비껴 떨어지면
 * 두 번 탭이 실패하고 한 번 탭(상세 열기)이 이긴다.
 */
const TAP_SLOP = 10;

export function mediaRatio(first: PostMediaResponse | undefined): number {
  if (!first || first.width <= 0 || first.height <= 0) {
    return 1;
  }
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, first.width / first.height));
}

interface SlideProps {
  item: PostMediaResponse;
  index: number;
  count: number;
  /** 글에 영상이 섞여 있어 "사진·영상"으로 센다. */
  mixed: boolean;
  /** 이 영상 장을 지금 재생한다. */
  active: boolean;
  /** 영상이 기본 재생 버튼으로 터치를 직접 받는다(상세). */
  controls: boolean;
  width: number;
  offset: SharedValue<number>;
  onPress?: () => void;
  onDoubleTap?: () => void;
}

/** 옆 사진으로 넘기는 동안 떠나는 사진은 조금 작아지고 흐려진다. */
function Slide({
  item,
  index,
  count,
  mixed,
  active,
  controls,
  width,
  offset,
  onPress,
  onDoubleTap,
}: SlideProps) {
  const { colors, space } = useTheme();
  const reduced = useReducedMotion();
  const isVideo = item.type === 'VIDEO';
  const position = mixed ? `사진·영상 ${count}개 중 ${index + 1}번째` : `사진 ${count}장 중 ${index + 1}번째`;
  const label =
    isVideo && item.durationMs !== null
      ? `${position}, 영상 ${spokenDuration(item.durationMs)}`
      : isVideo
        ? `${position}, 영상`
        : position;

  const animated = useAnimatedStyle(() => {
    if (reduced) {
      return { opacity: 1, transform: [{ scale: 1 }] };
    }
    const distance = Math.min(1, Math.abs(offset.get() / width - index));
    return {
      opacity: interpolate(distance, [0, 1], [1, 0.55]),
      transform: [{ scale: interpolate(distance, [0, 1], [1, 0.92]) }],
    };
  });

  const content = !item.url ? null : isVideo ? null : (
    <Image
      source={item.url}
      placeholder={item.thumbnailUrl}
      placeholderContentFit="cover"
      contentFit="cover"
      transition={reduced ? null : { duration: 240, effect: 'cross-dissolve' }}
      recyclingKey={item.url}
      accessibilityLabel={label}
      style={styles.fill}
    />
  );
  const pending = item.url ? null : (
    <View
      accessible
      accessibilityLabel={`${label}, 정리 중`}
      style={[styles.fill, styles.pending, { backgroundColor: colors.holdOff, padding: space(4) }]}
    >
      <AppText variant="caption" tone="muted">
        {isVideo ? '영상을 정리하고 있어요' : '사진을 정리하고 있어요'}
      </AppText>
    </View>
  );

  // 두 번 탭을 받는 사진은 제스처로 한 번 탭과 가른다. 두 번째 탭이 오지 않아야 한 번 탭이 된다.
  // 로그인 여부로 트리 모양이 바뀌면 목록이 다시 마운트되므로 감지기는 항상 두고 enabled로 끈다.
  const doubleTap = useTapGesture({
    enabled: Boolean(onDoubleTap),
    numberOfTaps: 2,
    runOnJS: true,
    testID: 'photo-double-tap',
    onActivate: () => onDoubleTap?.(),
  });
  const singleTap = useTapGesture({
    enabled: Boolean(onPress),
    maxDistance: TAP_SLOP,
    runOnJS: true,
    testID: 'photo-single-tap',
    onActivate: () => onPress?.(),
  });
  const gesture = useExclusiveGestures(doubleTap, singleTap);

  function surface(children: ReactNode, style: object) {
    return (
      <GestureDetector gesture={gesture}>
        <View
          accessible={Boolean(onPress) || isVideo}
          accessibilityRole={onPress ? 'imagebutton' : undefined}
          accessibilityLabel={onPress ? `${label}, 게시물 열기` : isVideo ? label : undefined}
          onAccessibilityTap={onPress}
          style={style}
        >
          {children}
        </View>
      </GestureDetector>
    );
  }

  return (
    <Animated.View style={[{ width }, styles.fill, animated]}>
      {pending ? (
        surface(pending, styles.fill)
      ) : isVideo ? (
        // 영상은 포스터·플레이어 위에 투명한 누르기 층을 깔고, 소리 버튼은 그 위에 둔다.
        // 기본 재생 버튼을 쓰는 상세에서는 누르기 층을 깔지 않는다. 깔면 재생·탐색을 누를 수 없다.
        // 라벨만 터치를 가로채지 않는 층에 둔다.
        <VideoSlide item={item} active={active}>
          {controls ? (
            <View
              accessible
              accessibilityLabel={label}
              pointerEvents="box-none"
              style={StyleSheet.absoluteFill}
            />
          ) : (
            surface(null, StyleSheet.absoluteFill)
          )}
        </VideoSlide>
      ) : (
        surface(content, styles.fill)
      )}
    </Animated.View>
  );
}

interface DotProps {
  index: number;
  width: number;
  offset: SharedValue<number>;
}

/** 보고 있는 사진의 점이 늘어난다. 손가락을 따라 움직이므로 자동 애니메이션이 아니다. */
function Dot({ index, width, offset }: DotProps) {
  const { colors } = useTheme();
  const animated = useAnimatedStyle(() => {
    const near = width > 0 ? 1 - Math.min(1, Math.abs(offset.get() / width - index)) : 0;
    return {
      opacity: 0.3 + 0.7 * near,
      transform: [{ scaleX: 1 + 1.6 * near }],
    };
  });
  return <Animated.View style={[styles.dot, { backgroundColor: colors.text }, animated]} />;
}

interface MediaCarouselProps {
  media: PostMediaResponse[];
  /** 주면 사진을 눌러 상세로 간다. */
  onPress?: () => void;
  /** 주면 사진을 두 번 탭할 때 부르고 큰 하트를 터뜨린다. 한 번 탭(onPress)과 겹치지 않는다. */
  onDoubleTap?: () => void;
  /** 넘겨서 멈춘 장 번호. 처음 그릴 때 0으로 한 번 알린다. */
  onPageChange?: (index: number) => void;
}

export function MediaCarousel({ media, onPress, onDoubleTap, onPageChange }: MediaCarouselProps) {
  const { colors, space } = useTheme();
  const video = useFeedVideo();
  const activeId = video?.activeId ?? null;
  const controls = video?.controls ?? false;
  const mixed = media.some((item) => item.type === 'VIDEO');
  const reportFirstPage = useEffectEvent(() => onPageChange?.(0));
  // 재활용으로 다시 그려지면 첫 장부터 시작하므로 그 사실을 알린다.
  useEffect(() => {
    reportFirstPage();
  }, []);
  const [width, setWidth] = useState(0);
  const [current, setCurrent] = useState(0);
  const [burst, setBurst] = useState(0);
  const offset = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.x);
  });
  const ratio = mediaRatio(media[0]);

  return (
    <View>
      <View
        testID="media-carousel"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ aspectRatio: ratio, backgroundColor: colors.holdOff }}
      >
        {width > 0 ? (
          <Animated.FlatList
            horizontal
            pagingEnabled
            data={media}
            keyExtractor={(item) => String(item.id)}
            showsHorizontalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            testID="media-pages"
            onMomentumScrollEnd={(event) => {
              const page = Math.round(event.nativeEvent.contentOffset.x / width);
              setCurrent(page);
              onPageChange?.(page);
            }}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            renderItem={({ item, index }) => (
              <Slide
                item={item}
                index={index}
                count={media.length}
                mixed={mixed}
                active={item.id === activeId}
                controls={controls}
                width={width}
                offset={offset}
                onPress={onPress}
                onDoubleTap={
                  onDoubleTap
                    ? () => {
                        setBurst((n) => n + 1);
                        onDoubleTap();
                      }
                    : undefined
                }
              />
            )}
          />
        ) : null}
        <HeartBurst trigger={burst} accent={colors.accent} />
      </View>
      {media.length > 1 ? (
        <View
          accessible
          accessibilityLabel={
            mixed
              ? `${media.length}개 중 ${current + 1}번째`
              : `${media.length}장 중 ${current + 1}번째 사진`
          }
          style={[styles.dots, { gap: space(3), paddingTop: space(3) }]}
        >
          {media.map((item, index) => (
            <Dot key={item.id} index={index} width={width} offset={offset} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pending: { justifyContent: 'flex-end' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
});
