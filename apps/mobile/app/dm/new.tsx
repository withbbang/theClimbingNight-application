import { type ComponentRef, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { useRouter } from 'expo-router';

import Animated, { FadeInDown, FadeOut, useReducedMotion } from 'react-native-reanimated';

import { RoleGate } from '@/components/auth/RoleGate';
import { UserPicker } from '@/components/dm/UserPicker';
import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { useAfterKeyboardShow } from '@/hooks/use-after-keyboard-show';
import { useCreateGroup, useOpenDirect } from '@/hooks/use-dm';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/error-message';
import type { UserSearchResponse } from '@/types/api/dm';

const TITLE_MAX = 30;

function NewConversation() {
  const router = useRouter();
  const { motion, space } = useTheme();
  const reduced = useReducedMotion();
  const [selected, setSelected] = useState<UserSearchResponse[]>([]);
  const [title, setTitle] = useState('');
  const direct = useOpenDirect();
  const group = useCreateGroup();
  const isGroup = selected.length >= 2;
  const pending = direct.isPending || group.isPending;
  const error = direct.error ?? group.error;
  const { reset: resetDirect } = direct;
  const { reset: resetGroup } = group;

  // 선택이나 방 이름을 바꾸면 앞선 실패 안내는 더는 맞지 않는다.
  function clearErrors() {
    // 보내는 중에 reset하면 진행 중인 요청과 끊겨 결과·오류가 화면에 오지 않는다. 끝난 오류만 지운다.
    if (!direct.isPending) {
      resetDirect();
    }
    if (!group.isPending) {
      resetGroup();
    }
  }
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const titleFocused = useRef(false);

  // 방 이름 칸은 목록 맨 끝에 있다. 키보드가 올라와 화면이 줄어든 뒤 끝까지 내려 보여 준다.
  // 키보드 이벤트가 포커스 이벤트보다 먼저 올 수 있어, 포커스는 줄어든 뒤에 확인한다.
  useAfterKeyboardShow(
    () => true,
    () => {
      if (titleFocused.current) {
        scrollRef.current?.scrollToEnd({ animated: true });
      }
    },
  );

  async function start() {
    const room = isGroup
      ? await group.submit({
          title: title.trim() === '' ? null : title.trim(),
          memberIds: selected.map((user) => user.id),
        })
      : await direct.submit(selected[0].id);
    if (room) {
      router.replace(`/dm/${room.id}`);
    }
  }

  return (
    <View
      ref={rootRef}
      style={styles.fill}
      onLayout={() => rootRef.current?.measureInWindow((_x, y) => setKeyboardOffset(y))}
    >
      {/* Screen은 iOS에서 키보드를 피하지 않는다(스크롤 쪽 automaticallyAdjustKeyboardInsets에 맡김).
          이 화면은 아래 고정 버튼이 있어 직접 줄인다. Android는 Screen이 밀어 올린다. */}
      <KeyboardAvoidingView
        enabled={Platform.OS === 'ios'}
        behavior="padding"
        // 부모가 창 위에서 내려온 만큼을 넘겨야 키보드와 겹친 만큼만 줄어든다(MessageInput과 같은 이유).
        keyboardVerticalOffset={keyboardOffset}
        style={styles.fill}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: space(4), paddingBottom: space(4) }}
        >
          <UserPicker
            selected={selected}
            onChange={(next) => {
              clearErrors();
              setSelected(next);
            }}
          />
          {isGroup ? (
            <Animated.View
              entering={
                reduced
                  ? undefined
                  : FadeInDown.springify()
                      .damping(motion.spring.damping)
                      .stiffness(motion.spring.stiffness)
              }
              exiting={reduced ? undefined : FadeOut.duration(160)}
            >
              <TextField
                label="방 이름 (선택)"
                value={title}
                onChangeText={(text) => {
                  clearErrors();
                  setTitle(text);
                }}
                maxLength={TITLE_MAX}
                placeholder="비워 두면 멤버 이름으로 보여요"
                onFocus={() => {
                  titleFocused.current = true;
                }}
                onBlur={() => {
                  titleFocused.current = false;
                }}
              />
            </Animated.View>
          ) : null}
        </ScrollView>
        <View style={{ gap: space(2), paddingTop: space(3) }}>
          {error ? <ErrorBanner message={errorMessage(error)} /> : null}
          <Button
            label={isGroup ? '단체방 만들기' : '대화 시작'}
            disabled={selected.length === 0}
            loading={pending}
            onPress={() => void start()}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

export default function NewConversationScreen() {
  const { space } = useTheme();
  return (
    <Screen>
      <View style={[styles.fill, { gap: space(4) }]}>
        <View style={styles.header}>
          <BackButton />
          <AppText variant="display" accessibilityRole="header">
            새 대화
          </AppText>
        </View>
        <RoleGate role="USER" description="로그인하면 대화를 시작할 수 있어요.">
          <NewConversation />
        </RoleGate>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
