import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CheckIcon } from 'phosphor-react-native/src/icons/Check';
import { XIcon } from 'phosphor-react-native/src/icons/X';
import Animated, {
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { Avatar } from '@/components/ui/Avatar';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { PulseHolds } from '@/components/ui/PulseHolds';
import { TextField } from '@/components/ui/TextField';
import { useUserSearch } from '@/hooks/use-dm';
import { usePressScale } from '@/hooks/use-press-scale';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/error-message';
import type { UserSearchResponse } from '@/types/api/dm';

const DEBOUNCE_MS = 300;
const MAX_STAGGER = 8;
const AVATAR_SIZE = 48;
const CHIP_AVATAR = 24;

interface UserPickerProps {
  selected: UserSearchResponse[];
  onChange: (next: UserSearchResponse[]) => void;
  /** 검색 결과에서 뺄 사용자(이미 방에 있는 사람 등). */
  excludeIds?: number[];
  /** 고를 수 있는 최대 인원. 넘으면 나머지 줄은 눌리지 않는다. */
  max?: number;
}

/** 칩은 scale 0.6에서 스프링으로 튀어나오고, 빠질 때는 opacity로 사라진다. */
function Chip({ user, onRemove }: { user: UserSearchResponse; onRemove: () => void }) {
  const { colors, motion, space } = useTheme();
  const reduced = useReducedMotion();
  const pop = useSharedValue(reduced ? 1 : 0);
  const press = usePressScale(0.92);

  useEffect(() => {
    if (!reduced) {
      pop.set(withSpring(1, motion.spring));
    }
  }, [motion.spring, pop, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, pop.get())),
    transform: [{ scale: 0.6 + 0.4 * pop.get() }],
  }));

  return (
    <Animated.View exiting={reduced ? undefined : FadeOut.duration(160)} style={style}>
      <Animated.View style={press.style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${user.nickname} 빼기`}
          hitSlop={6}
          onPress={onRemove}
          {...press.handlers}
          style={[
            styles.chip,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              gap: space(2),
              paddingLeft: space(1),
              paddingRight: space(3),
            },
          ]}
        >
          <Avatar nickname={user.nickname} imageUrl={user.avatarUrl} size={CHIP_AVATAR} />
          <AppText variant="caption" numberOfLines={1} style={styles.chipText}>
            {user.nickname}
          </AppText>
          <XIcon size={14} color={colors.textMuted} weight="bold" />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

function ResultRow({
  user,
  index,
  picked,
  disabled,
  onPress,
}: {
  user: UserSearchResponse;
  index: number;
  picked: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, motion, space } = useTheme();
  const reduced = useReducedMotion();
  const press = usePressScale();
  const check = useSharedValue(picked ? 1 : 0);

  useEffect(() => {
    const target = picked ? 1 : 0;
    check.set(reduced ? target : withSpring(target, motion.spring));
  }, [check, motion.spring, picked, reduced]);

  const checkStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, check.get())),
    transform: [{ scale: 0.6 + 0.4 * check.get() }],
  }));

  return (
    <FadeInItem index={Math.min(index, MAX_STAGGER)} style={{ marginBottom: space(2) }}>
      <Animated.View style={[press.style, disabled ? styles.dim : null]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={user.nickname}
          accessibilityState={{ selected: picked, disabled }}
          disabled={disabled}
          onPress={onPress}
          {...press.handlers}
          style={[styles.row, { gap: space(3), paddingVertical: space(2) }]}
        >
          <Avatar nickname={user.nickname} imageUrl={user.avatarUrl} size={AVATAR_SIZE} />
          <AppText variant="label" numberOfLines={1} style={styles.fill}>
            {user.nickname}
          </AppText>
          <Animated.View style={[styles.check, { backgroundColor: colors.accent }, checkStyle]}>
            <CheckIcon size={18} color={colors.onAccent} weight="bold" />
          </Animated.View>
        </Pressable>
      </Animated.View>
    </FadeInItem>
  );
}

/** 닉네임으로 사람을 찾아 여러 명 고른다. 새 대화와 초대에서 함께 쓴다. */
export function UserPicker({ selected, onChange, excludeIds = [], max }: UserPickerProps) {
  const { colors, space } = useTheme();
  const [text, setText] = useState('');
  const [keyword, setKeyword] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setKeyword(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useUserSearch(keyword);
  const searching = keyword.length >= 2;
  const results = (search.data ?? []).filter((user) => !excludeIds.includes(user.id));
  const full = max !== undefined && selected.length >= max;

  function toggle(user: UserSearchResponse) {
    const picked = selected.some((s) => s.id === user.id);
    if (picked) {
      onChange(selected.filter((s) => s.id !== user.id));
    } else if (!full) {
      onChange([...selected, user]);
    }
  }

  return (
    <View style={{ gap: space(3) }}>
      <TextField
        label="닉네임으로 찾기"
        value={text}
        onChangeText={setText}
        placeholder="두 글자 이상 입력해요"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      {full ? (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {max === 0 ? '방이 가득 찼어요' : `최대 ${max}명까지 고를 수 있어요`}
        </AppText>
      ) : null}
      {selected.length > 0 ? (
        <View style={[styles.chips, { gap: space(2) }]}>
          {selected.map((user) => (
            <Chip key={user.id} user={user} onRemove={() => toggle(user)} />
          ))}
        </View>
      ) : null}
      {searching && search.isPending ? (
        <View accessible accessibilityLabel="불러오는 중" style={{ paddingVertical: space(4) }}>
          <PulseHolds color={colors.accent} />
        </View>
      ) : null}
      {searching && search.isError ? <ErrorBanner message={errorMessage(search.error)} /> : null}
      {searching && search.isSuccess && results.length === 0 ? (
        <AppText tone="muted">찾는 사람이 없어요</AppText>
      ) : null}
      {searching && search.isSuccess ? (
        <View>
          {results.map((user, index) => {
            const picked = selected.some((s) => s.id === user.id);
            return (
              <ResultRow
                key={user.id}
                user={user}
                index={index}
                picked={picked}
                disabled={full && !picked}
                onPress={() => toggle(user)}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dim: { opacity: 0.45 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 18,
    maxWidth: 220,
  },
  chipText: { flexShrink: 1 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center' },
  check: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 9,
    borderBottomRightRadius: 13,
    borderBottomLeftRadius: 10,
  },
});
