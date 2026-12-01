import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ImageSquareIcon } from 'phosphor-react-native/src/icons/ImageSquare';
import { PaperPlaneRightIcon } from 'phosphor-react-native/src/icons/PaperPlaneRight';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { bodyLength, canSendBody, DM_BODY_MAX } from '@/lib/dm-messages';

/** 이 글자 수부터 남은 글자 수를 알린다. */
const COUNT_FROM = 900;
/** 본문 줄 높이 23 × 5줄 + 위아래 여백. 그 뒤로는 입력칸 안에서 스크롤한다. */
const MAX_INPUT_HEIGHT = 23 * 5 + 22;

interface MessageInputProps {
  onSend: (body: string) => void;
  /** 왼쪽 사진 버튼. 고르기는 방 화면이 한다. */
  onPickImages: () => void;
  /** 입력창 위에 띄울 보내기 오류. */
  error: string | null;
  /** 입력창을 담은 화면 영역이 창 위에서 내려온 거리. 키보드와 겹침을 재는 데 쓴다. */
  keyboardOffset?: number;
}

/** 한도를 넘는 글은 받지 않는다. 이모지도 한 글자로 센다. */
function clip(text: string) {
  return bodyLength(text) > DM_BODY_MAX ? [...text].slice(0, DM_BODY_MAX).join('') : text;
}

/** 홀드 모양 보내기 버튼. 글이 비면 꺼진 홀드로 돌아가고 눌리지 않는다. */
function SendButton({ ready, onPress }: { ready: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale(0.9);
  const on = useSharedValue(ready ? 1 : 0);

  useEffect(() => {
    on.set(reduced ? (ready ? 1 : 0) : withTiming(ready ? 1 : 0, { duration: 160 }));
  }, [on, ready, reduced]);

  const litStyle = useAnimatedStyle(() => ({ opacity: on.get() }));

  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="보내기"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        hitSlop={4}
        onPress={onPress}
        {...press.handlers}
        style={[styles.send, { backgroundColor: colors.holdOff }]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.send,
            { backgroundColor: colors.accent },
            litStyle,
          ]}
          pointerEvents="none"
        />
        <PaperPlaneRightIcon
          size={22}
          color={ready ? colors.onAccent : colors.textMuted}
          weight="bold"
        />
      </Pressable>
    </Animated.View>
  );
}

/** 입력칸 왼쪽의 사진 버튼. 보내기 버튼과 같은 크기지만 홀드 모양은 쓰지 않는다. */
function PhotoButton({ onPress }: { onPress: () => void }) {
  const { colors, radius } = useTheme();
  const press = usePressScale(0.9);
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="사진 보내기"
        hitSlop={4}
        onPress={onPress}
        {...press.handlers}
        style={[styles.photo, { backgroundColor: colors.surface, borderRadius: radius.input }]}
      >
        <ImageSquareIcon size={22} color={colors.text} weight="bold" />
      </Pressable>
    </Animated.View>
  );
}

/** 방 바닥에 붙는 입력 줄. 키보드 처리는 댓글 입력과 같다. */
export function MessageInput({
  onSend,
  onPickImages,
  error,
  keyboardOffset = 0,
}: MessageInputProps) {
  const { colors, radius, space } = useTheme();
  const [text, setText] = useState('');
  const ready = canSendBody(text);
  const length = bodyLength(text.trim());

  function send() {
    if (!ready) {
      return;
    }
    onSend(text);
    setText('');
  }

  return (
    <KeyboardAvoidingView
      // Android는 Screen이 밀어 올린다.
      enabled={Platform.OS === 'ios'}
      behavior="padding"
      // 부모가 창 위에서 내려온 만큼을 넘겨야 입력창이 키보드에 가리지 않는다(CommentInput과 같은 이유).
      keyboardVerticalOffset={keyboardOffset}
      style={{ gap: space(2), paddingTop: space(2) }}
    >
      {error ? <ErrorBanner message={error} /> : null}
      <View style={[styles.row, { gap: space(2) }]}>
        <PhotoButton onPress={onPickImages} />
        <TextInput
          accessibilityLabel="메시지 입력"
          placeholder="메시지 입력"
          placeholderTextColor={colors.textMuted}
          value={text}
          onChangeText={(next) => setText(clip(next))}
          multiline
          style={[
            styles.input,
            {
              color: colors.text,
              backgroundColor: colors.surface,
              borderRadius: radius.input,
              paddingHorizontal: space(4),
            },
          ]}
        />
        <SendButton ready={ready} onPress={send} />
      </View>
      {length >= COUNT_FROM ? (
        <AppText variant="caption" tone="muted" style={styles.count}>
          {`${length}/${DM_BODY_MAX}`}
        </AppText>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: MAX_INPUT_HEIGHT,
    fontFamily: 'Pretendard-Regular',
    fontSize: 16,
    paddingTop: 11,
    paddingBottom: 11,
  },
  photo: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  send: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    // 피드 NewPostButton과 같은 홀드 모양.
    borderTopLeftRadius: 20,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 22,
    borderBottomLeftRadius: 16,
  },
  count: { textAlign: 'right' },
});
