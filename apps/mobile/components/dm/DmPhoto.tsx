import { useState } from 'react';
import { StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';

import { Image, type ImageContentFit } from 'expo-image';

import { ImageBrokenIcon } from 'phosphor-react-native/src/icons/ImageBroken';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';
import { dmApi } from '@/lib/dm-api';
import type { DmImageResponse } from '@/types/api/dm';

const LOAD_FAILED = '사진을 불러오지 못했어요';

type PhotoSize = 'large' | 'small';

interface DmPhotoProps {
  image: DmImageResponse;
  size: PhotoSize;
  style: StyleProp<ImageStyle>;
  /** large일 때 small을 먼저 깔아 둔다. */
  placeholderSmall?: boolean;
  contentFit?: ImageContentFit;
}

/** 주소가 바뀌어도(서명·만료) 같은 사진은 같은 캐시를 쓴다. */
function source(image: DmImageResponse, size: PhotoSize) {
  return {
    uri: size === 'large' ? image.largeUrl : image.smallUrl,
    cacheKey: `dm-${image.mediaId}-${size}`,
  };
}

/** 사진을 그릴 수 없을 때 그 자리에 두는 꺼진 칸. small(썸네일)은 아이콘만 둔다. */
export function PhotoMissing({ size, style }: { size: PhotoSize; style: StyleProp<ImageStyle> }) {
  const { colors, space } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={LOAD_FAILED}
      style={[{ backgroundColor: colors.holdOff }, style, styles.failed, { gap: space(1) }]}
    >
      <ImageBrokenIcon size={size === 'large' ? 28 : 20} color={colors.textMuted} weight="bold" />
      {size === 'large' ? (
        <AppText variant="caption" tone="muted" style={styles.center}>
          {LOAD_FAILED}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * DM 사진 한 장. 주소는 1시간(운영진 5분)이면 만료되니, 못 불러오면 한 번만 새 주소를 받아 다시 그린다.
 * 그래도 안 되면 꺼진 칸에 안내를 둔다.
 */
export function DmPhoto({
  image,
  size,
  style,
  placeholderSmall = false,
  contentFit = 'cover',
}: DmPhotoProps) {
  const { colors } = useTheme();
  const givenKey = `${image.mediaId} ${image.largeUrl} ${image.smallUrl}`;
  const [given, setGiven] = useState(givenKey);
  const [current, setCurrent] = useState(image);
  const [state, setState] = useState<'first' | 'refreshing' | 'refreshed' | 'failed'>('first');
  // 다른 사진(또는 새로 받은 메시지 주소)이 오면 처음부터 다시 시도한다.
  if (givenKey !== given) {
    setGiven(givenKey);
    setCurrent(image);
    setState('first');
  }

  function onError() {
    if (state === 'refreshing') {
      return;
    }
    if (state !== 'first') {
      setState('failed');
      return;
    }
    setState('refreshing');
    const mediaId = current.mediaId;
    dmApi
      .image(mediaId)
      .then((status) => {
        if (status.image) {
          setCurrent(status.image);
          setState('refreshed');
        } else {
          setState('failed');
        }
      })
      .catch(() => setState('failed'));
  }

  if (state === 'failed') {
    return <PhotoMissing size={size} style={style} />;
  }

  return (
    <Image
      source={source(current, size)}
      placeholder={size === 'large' && placeholderSmall ? source(current, 'small') : undefined}
      placeholderContentFit={contentFit}
      contentFit={contentFit}
      recyclingKey={`dm-${current.mediaId}-${size}`}
      transition={0}
      onError={onError}
      style={[{ backgroundColor: colors.holdOff }, style]}
    />
  );
}

const styles = StyleSheet.create({
  failed: { alignItems: 'center', justifyContent: 'center', padding: 8 },
  center: { textAlign: 'center' },
});
