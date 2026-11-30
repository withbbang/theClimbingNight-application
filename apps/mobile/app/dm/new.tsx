import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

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
    <View style={styles.fill}>
      <ScrollView
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(4), paddingBottom: space(4) }}
      >
        <UserPicker selected={selected} onChange={setSelected} />
        {isGroup ? (
          <Animated.View
            entering={
              reduced
                ? undefined
                : FadeInDown.springify().damping(motion.spring.damping).stiffness(motion.spring.stiffness)
            }
            exiting={reduced ? undefined : FadeOut.duration(160)}
          >
            <TextField
              label="방 이름 (선택)"
              value={title}
              onChangeText={setTitle}
              maxLength={TITLE_MAX}
              placeholder="비워 두면 멤버 이름으로 보여요"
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
