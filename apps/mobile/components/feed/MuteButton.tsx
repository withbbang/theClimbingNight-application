import { Pressable, StyleSheet, View } from 'react-native';

import { SpeakerSimpleHighIcon } from 'phosphor-react-native/src/icons/SpeakerSimpleHigh';
import { SpeakerSimpleSlashIcon } from 'phosphor-react-native/src/icons/SpeakerSimpleSlash';
import Animated from 'react-native-reanimated';

import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';

const SIZE = 32;

/** 영상 위 소리 버튼. 어떤 화면 위에서도 보이게 옅은 받침을 깐다. */
export function MuteButton({ muted, onPress }: { muted: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const press = usePressScale(0.86);
  const Icon = muted ? SpeakerSimpleSlashIcon : SpeakerSimpleHighIcon;
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muted ? '소리 켜기' : '소리 끄기'}
        // 32pt 원에 손가락 자리를 더해 44pt 넘게 받는다.
        hitSlop={8}
        onPress={onPress}
        {...press.handlers}
        style={styles.button}
      >
        <View style={[styles.shade, { backgroundColor: colors.photoShade }]} />
        <Icon size={16} color={colors.onPhoto} weight="fill" />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shade: { ...StyleSheet.absoluteFill, opacity: 0.62 },
});
