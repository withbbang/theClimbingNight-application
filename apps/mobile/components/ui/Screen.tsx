import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAndroidKeyboardShown } from '@/hooks/use-android-keyboard-shown';
import { useTheme } from '@/hooks/use-theme';

interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  /** 탭 화면은 탭 막대가 아래 여백을 맡는다. */
  bottomInset?: boolean;
}

export function Screen({ children, scroll = false, bottomInset = true }: ScreenProps) {
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  // Android에서 키보드가 뜨면 아래 KeyboardAvoidingView가 키보드 높이만큼 밀어 올린다.
  // 키보드가 내비게이션 바 영역까지 덮으므로 그 inset을 또 더하면 키보드 위에 빈 줄이 생긴다.
  const keyboardShown = useAndroidKeyboardShown();
  const safeBottom = keyboardShown ? 0 : insets.bottom;
  const padding = {
    paddingTop: insets.top + space(4),
    // 직접 스크롤하는 탭 화면은 내용이 탭 막대 바로 위에서 잘리게 아래를 비우지 않는다.
    paddingBottom: bottomInset ? safeBottom + space(5) : scroll ? space(5) : 0,
    paddingHorizontal: space(6),
  };

  return (
    <KeyboardAvoidingView
      // Android는 edge-to-edge라 창이 줄지 않으므로 직접 밀어 올린다.
      // iOS에서 이러면 입력칸까지 스크롤되지 않아, 스크롤하는 쪽의 automaticallyAdjustKeyboardInsets에 맡긴다.
      enabled={Platform.OS === 'android'}
      behavior="padding"
      style={[styles.fill, { backgroundColor: colors.background }]}
    >
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.grow, padding]}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, padding]}>{children}</View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 }, grow: { flexGrow: 1 } });
