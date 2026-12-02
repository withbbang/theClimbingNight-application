import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useLocalSearchParams, useRouter } from 'expo-router';

import Animated, {
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { RoleGate } from '@/components/auth/RoleGate';
import { RoomAvatar } from '@/components/dm/RoomAvatar';
import { UserPicker } from '@/components/dm/UserPicker';
import { AppText } from '@/components/ui/AppText';
import { Avatar } from '@/components/ui/Avatar';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ConfirmAction } from '@/components/ui/ConfirmAction';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { Notice } from '@/components/ui/Notice';
import { QueryState } from '@/components/ui/QueryState';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Toggle } from '@/components/ui/Toggle';
import { useDmRoom, useInvite, useLeaveRoom, useRenameRoom, useSetMuted } from '@/hooks/use-dm';
import { useLeaveRoomScreens } from '@/hooks/use-leave-room-screens';
import { usePressScale } from '@/hooks/use-press-scale';
import { useSession } from '@/hooks/use-session';
import { useTheme } from '@/hooks/use-theme';
import { roomTitle } from '@/lib/dm-messages';
import { errorMessage } from '@/lib/error-message';
import { parseId } from '@/lib/parse-id';
import type { DmMemberResponse, DmRoomResponse, UserSearchResponse } from '@/types/api/dm';

const TITLE_MAX = 30;
const ROOM_MAX = 100;
const WITHDRAWN = '탈퇴한 사용자';
const HERO = 72;
const AVATAR = 44;

function Hero({ room, myId }: { room: DmRoomResponse; myId: number }) {
  const { motion, space } = useTheme();
  const reduced = useReducedMotion();
  const pop = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) {
      pop.set(withSpring(1, motion.spring));
    }
  }, [motion.spring, pop, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, pop.get())),
    transform: [{ scale: 0.7 + 0.3 * pop.get() }],
  }));
  const others = room.members.filter((member) => member.id !== myId);
  return (
    <View style={[styles.hero, { gap: space(3) }]}>
      <Animated.View style={style}>
        <RoomAvatar members={others.length > 0 ? others : room.members} type={room.type} size={HERO} />
      </Animated.View>
      <AppText variant="display" accessibilityRole="header" style={styles.center}>
        {roomTitle(room, myId)}
      </AppText>
    </View>
  );
}

function Rename({ room }: { room: DmRoomResponse }) {
  const { space } = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(room.title ?? '');
  const rename = useRenameRoom(room.id);

  async function save() {
    const trimmed = text.trim();
    if ((await rename.submit(trimmed === '' ? null : trimmed)) !== undefined) {
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <Button
        label="방 이름 바꾸기"
        variant="secondary"
        onPress={() => {
          setText(room.title ?? '');
          setOpen(true);
        }}
      />
    );
  }
  return (
    <Animated.View style={{ gap: space(3) }}>
      <TextField
        label="방 이름"
        value={text}
        onChangeText={setText}
        maxLength={TITLE_MAX}
        placeholder="비우면 멤버 이름으로 보여요"
      />
      {rename.error ? <ErrorBanner message={errorMessage(rename.error)} /> : null}
      <Button label="저장" loading={rename.isPending} onPress={() => void save()} />
      <Button label="취소" variant="text" disabled={rename.isPending} onPress={() => setOpen(false)} />
    </Animated.View>
  );
}

function MemberRow({
  member,
  index,
  isMe,
  directLeft,
}: {
  member: DmMemberResponse;
  index: number;
  isMe: boolean;
  directLeft: boolean;
}) {
  const router = useRouter();
  const { space } = useTheme();
  const press = usePressScale();
  const withdrawn = member.nickname === null;
  const name = member.nickname ?? WITHDRAWN;
  const tappable = !isMe && !withdrawn;
  const body = (
    <View style={[styles.row, { gap: space(3) }]}>
      <Avatar nickname={name} imageUrl={member.avatarUrl} size={AVATAR} />
      <View style={styles.fill}>
        <AppText variant="label" numberOfLines={1}>
          {name}
        </AppText>
        {directLeft ? (
          <AppText variant="caption" tone="muted">
            대화방을 나갔어요
          </AppText>
        ) : null}
      </View>
      {isMe ? (
        <AppText variant="caption" tone="muted">
          나
        </AppText>
      ) : null}
    </View>
  );
  return (
    <FadeInItem index={Math.min(index, 8)}>
      {tappable ? (
        <Animated.View style={press.style}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={name}
            onPress={() => router.push(`/users/${member.id}`)}
            {...press.handlers}
          >
            {body}
          </Pressable>
        </Animated.View>
      ) : (
        <View accessible accessibilityLabel={isMe ? `${name}, 나` : name}>
          {body}
        </View>
      )}
    </FadeInItem>
  );
}

function Invite({ room, activeCount }: { room: DmRoomResponse; activeCount: number }) {
  const { motion, space } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<UserSearchResponse[]>([]);
  const invite = useInvite(room.id);

  async function send() {
    if ((await invite.submit(selected.map((user) => user.id))) !== undefined) {
      setSelected([]);
      setOpen(false);
    }
  }

  if (!open) {
    return <Button label="초대하기" variant="secondary" onPress={() => setOpen(true)} />;
  }
  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : FadeInDown.springify().damping(motion.spring.damping).stiffness(motion.spring.stiffness)
      }
      exiting={reduced ? undefined : FadeOut.duration(160)}
      style={{ gap: space(3) }}
    >
      <UserPicker
        selected={selected}
        onChange={setSelected}
        excludeIds={room.members.filter((member) => member.active).map((member) => member.id)}
        max={Math.max(0, ROOM_MAX - activeCount)}
      />
      {invite.error ? <ErrorBanner message={errorMessage(invite.error)} /> : null}
      <Button
        label="초대 보내기"
        disabled={selected.length === 0}
        loading={invite.isPending}
        onPress={() => void send()}
      />
      <Button
        label="취소"
        variant="text"
        disabled={invite.isPending}
        onPress={() => {
          setSelected([]);
          setOpen(false);
        }}
      />
    </Animated.View>
  );
}

function MuteToggle({ room }: { room: DmRoomResponse }) {
  const { space } = useTheme();
  const setMuted = useSetMuted(room.id);
  // 누르는 즉시 보여 주고, 서버 값이 바뀌어 오면 서버 값을 따른다. 실패하면 되돌린다.
  const [optimistic, setOptimistic] = useState<{ value: boolean; from: boolean } | null>(null);
  const shown = optimistic && optimistic.from === room.muted ? optimistic.value : room.muted;

  // 요청 중 연타는 보내지도, 값을 바꾸지도 않는다. (submit의 중복 방지 undefined를 실패로 오해하지 않게)
  const sending = useRef(false);

  async function change(muted: boolean) {
    if (sending.current) {
      return;
    }
    sending.current = true;
    setOptimistic({ value: muted, from: room.muted });
    try {
      if ((await setMuted.submit(muted)) === undefined) {
        setOptimistic(null);
      }
    } finally {
      sending.current = false;
    }
  }

  return (
    <View style={{ gap: space(2) }}>
      <Toggle
        label="알림 끄기"
        description="이 대화방의 새 메시지 알림을 받지 않아요."
        value={shown}
        disabled={setMuted.isPending}
        onChange={(muted) => void change(muted)}
      />
      {setMuted.error ? <ErrorBanner message={errorMessage(setMuted.error)} /> : null}
    </View>
  );
}

function Info({ room, myId }: { room: DmRoomResponse; myId: number }) {
  const leaveScreens = useLeaveRoomScreens();
  const { space } = useTheme();
  const leave = useLeaveRoom(room.id);
  const group = room.type === 'GROUP';
  const active = room.members.filter((member) => member.active);
  const shown = group ? active : room.members.filter((member) => member.id !== myId);
  const message = group ? '다른 멤버에게 나갔다고 보여요' : '내 목록에서 대화가 사라져요';

  async function leaveRoom() {
    if ((await leave.submit(undefined)) === undefined) {
      return false;
    }
    // 방 화면도 스택에서 빼야 목록에서 뒤로 갔을 때 나간 방이 나오지 않는다.
    leaveScreens(room.id);
    return true;
  }

  return (
    <View style={{ gap: space(5) }}>
      <Hero room={room} myId={myId} />
      {group ? (
        <FadeInItem index={1}>
          <Rename key={room.title ?? ''} room={room} />
        </FadeInItem>
      ) : null}
      <FadeInItem index={2}>
        <MuteToggle room={room} />
      </FadeInItem>
      <View style={{ gap: space(2) }}>
        <FadeInItem index={3}>
          <AppText variant="title" accessibilityRole="header">
            {group ? `멤버 ${active.length}명` : '대화 상대'}
          </AppText>
        </FadeInItem>
        {shown.map((member, index) => (
          <MemberRow
            key={member.id}
            member={member}
            index={index + 4}
            isMe={member.id === myId}
            directLeft={!group && !member.active}
          />
        ))}
      </View>
      {group ? <Invite room={room} activeCount={active.length} /> : null}
      <ConfirmAction
        tone="danger"
        label="나가기"
        confirmLabel="나가기"
        message={message}
        loading={leave.isPending}
        error={leave.error ? errorMessage(leave.error) : null}
        onConfirm={leaveRoom}
      />
    </View>
  );
}

function InfoScreen({ id }: { id: number }) {
  const session = useSession();
  const myId = session.status === 'authenticated' ? session.tokens.user.id : 0;
  const query = useDmRoom(id);
  return <QueryState query={query}>{(room) => <Info room={room} myId={myId} />}</QueryState>;
}

export default function DmInfoScreen() {
  const params = useLocalSearchParams();
  const id = parseId(params.id);
  return (
    <Screen scroll>
      <BackButton />
      <RoleGate role="USER" description="로그인하면 대화방 정보를 볼 수 있어요.">
        {id === null ? (
          <Notice title="대화방을 찾을 수 없어요" description="주소가 올바르지 않아요." />
        ) : (
          <InfoScreen key={id} id={id} />
        )}
      </RoleGate>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  hero: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
});
