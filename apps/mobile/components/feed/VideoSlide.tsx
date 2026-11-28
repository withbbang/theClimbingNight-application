import { type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Image } from 'expo-image';
import { VideoView, type VideoPlayer } from 'expo-video';

import { PlayIcon } from 'phosphor-react-native/src/icons/Play';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useFeedVideo } from '@/components/feed/FeedVideoProvider';
import { MuteButton } from '@/components/feed/MuteButton';
import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration } from '@/lib/video-duration';
import type { PostMediaResponse } from '@/types/api/post';

const PLAY = 52;
// Android는 목록 안에서 겹치고 움직이니 textureView. 런타임에 바꾸면 안 되므로 상수로 둔다.
const SURFACE = Platform.OS === 'android' ? 'textureView' : undefined;

/**
 * 플레이어를 그리는 층. 첫 프레임이 그려진 뒤에야 포스터 위로 드러난다.
 * controls면 기본 재생 버튼·탐색 막대·전체 화면을 보이고 터치를 받는다(상세).
 */
function VideoLayer({ player, controls }: { player: VideoPlayer; controls: boolean }) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(0);
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    // Android의 VideoView는 onTouchEvent에서 터치를 모두 받아 간다. pointerEvents="none" 감싸개가
    // 네이티브에서 터치를 막도록 실제 뷰로 남긴다(납작하게 만들지 않음).
    <Animated.View
      pointerEvents={controls ? 'auto' : 'none'}
      collapsable={false}
      style={[StyleSheet.absoluteFill, fade]}
    >
      <VideoView
        player={player}
        nativeControls={controls}
        contentFit="cover"
        surfaceType={SURFACE}
        onFirstFrameRender={() => shown.set(reduced ? 1 : withTiming(1, { duration: 200 }))}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

interface VideoSlideProps {
  item: PostMediaResponse;
  /** 이 장을 지금 재생해야 한다. */
  active: boolean;
  /** 포스터·영상 위, 소리 버튼 아래에 깔리는 층. 누르기 제스처를 받는다. */
  children?: ReactNode;
}

/** 피드의 영상 한 장. 플레이어는 화면이 하나만 갖고, 지금 실린 장만 그것을 그린다. */
export function VideoSlide({ item, active, children }: VideoSlideProps) {
  const { colors, space } = useTheme();
  const video = useFeedVideo();
  const controls = video?.controls ?? false;
  const failed = active && video?.failedId === item.id;
  const playing = Boolean(video?.allowed) && active && !failed;
  // 다른 카드의 영상이 아직 실려 있으면 그리지 않는다. 엉뚱한 화면이 붙지 않게.
  // 상세(controls)는 자동 재생을 못 해도 플레이어를 그려 두고 사용자가 재생을 누르게 한다.
  const drawPlayer =
    video !== null && (controls ? active && !failed : playing) && video.loadedId === item.id;
  const showPlayIcon = !failed && (controls ? !active : !playing);
  // 상세는 기본 재생 막대가 길이를 보인다. Android 기본 막대에는 소리 버튼이 없어 따로 둔다.
  const showDuration = item.durationMs !== null && !(controls && drawPlayer);
  const showMute = video !== null && (controls ? drawPlayer && Platform.OS === 'android' : playing);

  return (
    <View style={styles.fill}>
      <Image
        source={item.posterUrl}
        placeholder={item.thumbnailUrl}
        placeholderContentFit="cover"
        contentFit="cover"
        transition={null}
        recyclingKey={String(item.id)}
        style={StyleSheet.absoluteFill}
      />
      {drawPlayer ? <VideoLayer key={item.id} player={video.player} controls={controls} /> : null}
      {!showPlayIcon ? null : (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          {/* 올리기 버튼과 같은 홀드 모양 받침. */}
          <View testID="video-play-icon" style={styles.play}>
            <View style={[styles.shade, { backgroundColor: colors.photoShade }]} />
            <PlayIcon size={22} color={colors.onPhoto} weight="fill" style={styles.playGlyph} />
          </View>
        </View>
      )}
      {failed ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={[styles.message, { padding: space(3), borderRadius: space(3) }]}>
            <View style={[styles.shade, { backgroundColor: colors.photoShade }]} />
            <AppText variant="caption" style={{ color: colors.onPhoto }}>
              영상을 재생할 수 없어요.
            </AppText>
          </View>
        </View>
      ) : null}
      {children}
      <View
        pointerEvents="box-none"
        style={[
          styles.corner,
          // 상세에서는 아래쪽을 기본 재생 막대가 쓰니 소리 버튼을 위로 올린다.
          controls
            ? { right: space(3), top: space(3), gap: space(2) }
            : { right: space(3), bottom: space(3), gap: space(2) },
        ]}
      >
        {showDuration && item.durationMs !== null ? (
          <View pointerEvents="none" style={styles.duration}>
            <View style={[styles.shade, { backgroundColor: colors.photoShade }]} />
            <AppText variant="caption" style={[styles.durationText, { color: colors.onPhoto }]}>
              {formatDuration(item.durationMs)}
            </AppText>
          </View>
        ) : null}
        {video && showMute ? <MuteButton muted={video.muted} onPress={video.toggleMuted} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  shade: { ...StyleSheet.absoluteFill, opacity: 0.62 },
  play: {
    width: PLAY,
    height: PLAY,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 17,
    borderBottomRightRadius: 26,
    borderBottomLeftRadius: 19,
  },
  // 삼각형의 무게 중심을 맞춘다.
  playGlyph: { marginLeft: 3 },
  message: { overflow: 'hidden' },
  corner: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  duration: {
    height: 22,
    paddingHorizontal: 7,
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 6,
  },
  durationText: {
    fontFamily: 'Pretendard-ExtraBold',
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
});
