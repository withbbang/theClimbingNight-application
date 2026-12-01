import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { launchImageLibraryAsync } from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list';
import { useQueryClient } from '@tanstack/react-query';
import { ChatCircleIcon } from 'phosphor-react-native/src/icons/ChatCircle';
import { DotsThreeIcon } from 'phosphor-react-native/src/icons/DotsThree';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { RoleGate } from '@/components/auth/RoleGate';
import { BlockedFold } from '@/components/dm/BlockedFold';
import { MessageBubble } from '@/components/dm/MessageBubble';
import { hasMessageMenu, MessageMenu } from '@/components/dm/MessageMenu';
import { MessageInput } from '@/components/dm/MessageInput';
import { PhotoViewer } from '@/components/dm/PhotoViewer';
import { SystemLine } from '@/components/dm/SystemLine';
import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { FloatingIcon } from '@/components/ui/FloatingIcon';
import { Notice } from '@/components/ui/Notice';
import { QueryState } from '@/components/ui/QueryState';
import { Screen } from '@/components/ui/Screen';
import { useAfterKeyboardShow } from '@/hooks/use-after-keyboard-show';
import { dmKeys, useDmRoom } from '@/hooks/use-dm';
import { useDmPolling } from '@/hooks/use-dm-polling';
import { PICK_FAILED } from '@/hooks/use-post-draft';
import { usePressScale } from '@/hooks/use-press-scale';
import { useBlocks } from '@/hooks/use-moderation';
import { useRoomMessages } from '@/hooks/use-room-messages';
import { useSession } from '@/hooks/use-session';
import { AUTOSCROLL_TO_BOTTOM_THRESHOLD, useStickToBottom } from '@/hooks/use-stick-to-bottom';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api-error';
import {
  discardDmImage,
  DM_IMAGE_PICK_LIMIT,
  retryDmImage,
  sendDmImages,
} from '@/lib/dm-image-sender';
import { impactLight } from '@/lib/haptics';
import { roomTitle } from '@/lib/dm-messages';
import { roomRows, type RoomRow } from '@/lib/dm-room-rows';
import { errorMessage } from '@/lib/error-message';
import { parseId } from '@/lib/parse-id';
import type { DmImageResponse, DmRoomResponse } from '@/types/api/dm';

/** 맨 아래에서 이만큼 안쪽이면 맨 아래에 있는 것으로 본다. */
const NEAR_BOTTOM = 80;

function newestServerId(rows: RoomRow[]) {
  let max = 0;
  for (const row of rows) {
    if (row.kind === 'message' && row.message.id > max) {
      max = row.message.id;
    }
  }
  return max;
}

function InfoButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const press = usePressScale(0.9);
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="대화방 정보"
        hitSlop={8}
        onPress={onPress}
        {...press.handlers}
        style={[styles.info, styles.center]}
      >
        <DotsThreeIcon size={26} color={colors.text} weight="bold" />
      </Pressable>
    </Animated.View>
  );
}

function Header({ room, myId }: { room: DmRoomResponse | undefined; myId: number }) {
  const router = useRouter();
  const { space } = useTheme();
  const title = room ? roomTitle(room, myId) : '';
  const active = room?.members.filter((member) => member.active).length ?? 0;
  const group = room?.type === 'GROUP';
  return (
    <View style={[styles.header, { gap: space(1) }]}>
      <BackButton />
      <View
        style={[styles.title, { gap: space(2) }]}
        accessible
        accessibilityRole="header"
        accessibilityLabel={group ? `${title}, ${active}명` : title}
      >
        <AppText variant="title" numberOfLines={1} style={styles.shrink}>
          {title}
        </AppText>
        {group ? (
          <AppText variant="label" tone="muted">
            {String(active)}
          </AppText>
        ) : null}
      </View>
      {room ? <InfoButton onPress={() => router.push(`/dm/${room.id}/info`)} /> : null}
    </View>
  );
}

function Messages({
  room,
  myId,
  chat,
}: {
  room: DmRoomResponse;
  myId: number;
  chat: ReturnType<typeof useRoomMessages>;
}) {
  const { space } = useTheme();
  const client = useQueryClient();
  const reduced = useReducedMotion();
  const [viewing, setViewing] = useState<DmImageResponse | null>(null);
  const listRef = useRef<FlashListRef<RoomRow>>(null);
  // 맨 아래 근처에서 차단 메시지를 펼치거나 메뉴를 열면 늘어난 만큼 맨 아래로 붙인다(훅 설명 참고).
  const stick = useStickToBottom(() => listRef.current?.scrollToEnd({ animated: !reduced }));
  const rows = useMemo(
    () => roomRows(chat.messages, room.members, myId),
    [chat.messages, myId, room.members],
  );
  // 처음 열 때 받은 것보다 새 메시지만 올라오는 연출을 준다. 이전 메시지는 id가 더 작다.
  const [openedAt] = useState(() => newestServerId(rows));
  // 재활용으로 다시 그려질 때는 끝 상태에서 시작하도록 한 번 나온 줄을 기억한다.
  const [shown] = useState(() => new Set<string>(rows.map((row) => row.key)));
  const [openKey, setOpenKey] = useState<string | null>(null);
  // 단체방에서 차단한 사람의 접힌 메시지 중 펼친 것. 화면에만 둔다.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const blocks = useBlocks();
  const blockedIds = useMemo(
    () => new Set(blocks.data?.map((block) => block.userId)),
    [blocks.data],
  );
  const extraData = useMemo(
    () => ({ openKey, unfolded, blockedIds }),
    [openKey, unfolded, blockedIds],
  );
  const nearBottom = useRef(true);
  const { markSeen } = chat;

  useEffect(() => {
    for (const row of rows) {
      shown.add(row.key);
    }
  }, [rows, shown]);

  // 내가 보낸 말풍선은 위를 보던 중이어도 맨 아래로 내려가 보여 준다.
  const last = rows.at(-1);
  const sentKey =
    last?.kind === 'message' &&
    (last.message.local === 'sending' || last.message.local === 'uploading')
      ? last.key
      : null;
  useEffect(() => {
    if (!sentKey) {
      return;
    }
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(timer);
  }, [sentKey]);

  // 맨 아래를 보던 중에 키보드가 올라오면 마지막 메시지가 가리지 않게 따라 내려간다.
  // iOS는 목록이 다 줄어든 뒤에 내려야 끝까지 간다(useAfterKeyboardShow 참고).
  useAfterKeyboardShow(
    () => nearBottom.current,
    () => listRef.current?.scrollToEnd({ animated: true }),
  );

  const onViewable = useMemo(
    () =>
      ({ viewableItems }: { viewableItems: ViewToken<RoomRow>[] }) => {
        let max = 0;
        for (const token of viewableItems) {
          const row = token.item;
          if (row?.kind === 'message' && row.message.id > max) {
            max = row.message.id;
          }
        }
        if (max > 0) {
          markSeen(max);
        }
      },
    [markSeen],
  );

  return (
    <>
      <FlashList
        ref={listRef}
        accessibilityLabel="메시지"
        data={rows}
        keyExtractor={(row) => row.key}
        getItemType={(row) => (row.kind === 'message' ? (row.mine ? 'mine' : 'theirs') : row.kind)}
        extraData={extraData}
        renderItem={({ item }) => {
          if (item.kind === 'day') {
            return <SystemLine key={item.key} text={item.label} tone="default" />;
          }
          if (item.kind === 'system') {
            return <SystemLine key={item.key} text={item.text} />;
          }
          const { message } = item;
          const clientMessageId = message.clientMessageId ?? '';
          const menuable = hasMessageMenu(message) && (!item.mine || message.sender !== null);
          const bubble = (
            <MessageBubble
              key={item.key}
              message={message}
              mine={item.mine}
              joinPrev={item.joinPrev}
              joinNext={item.joinNext}
              showTime={item.showTime}
              unread={item.unread}
              rise={!shown.has(item.key) && (message.id < 0 || message.id > openedAt)}
              open={openKey === item.key}
              onToggle={() => setOpenKey((key) => (key === item.key ? null : item.key))}
              // 사진은 사진 큐로 다시 보내고, 지울 때 준비한 파일도 지운다.
              onRetry={() => {
                setOpenKey(null);
                if (message.localImage) {
                  void retryDmImage(client, room.id, clientMessageId);
                } else {
                  chat.retry(clientMessageId);
                }
              }}
              onDiscard={() => {
                setOpenKey(null);
                if (message.localImage) {
                  discardDmImage(client, room.id, clientMessageId);
                } else {
                  chat.discard(clientMessageId);
                }
              }}
              onOpenImage={setViewing}
              onLongPress={
                menuable
                  ? () => {
                      impactLight();
                      stick.arm();
                      setOpenKey(item.key);
                    }
                  : undefined
              }
              menu={
                openKey === item.key ? (
                  <MessageMenu
                    message={message}
                    room={room}
                    myId={myId}
                    onClose={() => setOpenKey(null)}
                  />
                ) : null
              }
            />
          );
          const folded =
            room.type === 'GROUP' &&
            !item.mine &&
            message.sender !== null &&
            blockedIds.has(message.sender.id);
          return folded ? (
            <BlockedFold
              key={item.key}
              open={unfolded.has(item.key)}
              onOpen={() => {
                stick.arm();
                setUnfolded((set) => new Set(set).add(item.key));
              }}
            >
              {bubble}
            </BlockedFold>
          ) : (
            bubble
          );
        }}
        maintainVisibleContentPosition={{
          startRenderingFromBottom: true,
          autoscrollToBottomThreshold: AUTOSCROLL_TO_BOTTOM_THRESHOLD,
        }}
        onStartReached={chat.loadOlder}
        onViewableItemsChanged={onViewable}
        onScroll={({ nativeEvent }) => {
          stick.onScroll(nativeEvent);
          const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
          nearBottom.current =
            contentSize.height - (contentOffset.y + layoutMeasurement.height) < NEAR_BOTTOM;
        }}
        onContentSizeChange={stick.onContentSizeChange}
        onScrollBeginDrag={stick.onScrollBeginDrag}
        onScrollEndDrag={stick.onScrollEndDrag}
        onMomentumScrollBegin={stick.onMomentumScrollBegin}
        onMomentumScrollEnd={stick.onMomentumScrollEnd}
        scrollEventThrottle={100}
        contentContainerStyle={{ paddingBottom: space(2) }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      />
      <PhotoViewer image={viewing} onClose={() => setViewing(null)} />
    </>
  );
}

function Room({ room, myId }: { room: DmRoomResponse; myId: number }) {
  // 안 읽은 사람 수는 dm.room.read 이벤트가 방 정보 캐시를 고친다.
  const chat = useRoomMessages(room.id);
  const roomKeys = useMemo(() => [dmKeys.room(room.id)], [room.id]);
  // 연결이 열려 있지 않은 동안에는 이벤트가 오지 않으니 방 정보를 주기로 다시 받는다.
  useDmPolling(roomKeys);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const client = useQueryClient();
  const [pickError, setPickError] = useState<string | null>(null);
  const meMember = room.members.find((member) => member.id === myId);

  async function pickImages() {
    setPickError(null);
    const result = await launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: DM_IMAGE_PICK_LIMIT,
      orderedSelection: true,
      // 보내기 전에 다시 줄여 저장하므로 고를 때는 압축하지 않는다.
      quality: 1,
    }).catch(() => null);
    if (!result) {
      setPickError(PICK_FAILED);
      return;
    }
    if (result.canceled || result.assets.length === 0) {
      return;
    }
    // 보낼 수 없는 방이어도 서버 오류로 실패 말풍선이 된다(글과 같은 규칙).
    sendDmImages(
      client,
      room.id,
      {
        id: myId,
        nickname: meMember?.nickname ?? '',
        avatarUrl: meMember?.avatarUrl ?? null,
      },
      result.assets.slice(0, DM_IMAGE_PICK_LIMIT),
    );
  }

  return (
    <View
      ref={rootRef}
      style={styles.fill}
      onLayout={() => rootRef.current?.measureInWindow((_x, y) => setKeyboardOffset(y))}
    >
      <View style={styles.fill}>
        <QueryState query={chat.query}>
          {() => <Messages room={room} myId={myId} chat={chat} />}
        </QueryState>
      </View>
      {chat.query.data ? (
        // 첫 페이지가 와야 사진 큐가 말풍선을 넣을 수 있다. 그래서 입력창(사진 버튼)도 그 뒤에 보인다.
        <MessageInput
          onSend={(body) => {
            setPickError(null);
            chat.send(body);
          }}
          onPickImages={() => void pickImages()}
          error={pickError ?? (chat.sendError ? errorMessage(chat.sendError) : null)}
          keyboardOffset={keyboardOffset}
        />
      ) : null}
    </View>
  );
}

function RoomNotFound() {
  const router = useRouter();
  return (
    <Notice
      illustration={<FloatingIcon icon={ChatCircleIcon} />}
      title="대화방을 찾을 수 없어요"
      description="나갔거나 없어진 대화방이에요."
      actionLabel="대화 목록"
      onAction={() => router.dismissTo('/dm')}
    />
  );
}

function RoomScreen({ id }: { id: number }) {
  const session = useSession();
  const myId = session.status === 'authenticated' ? session.tokens.user.id : 0;
  const query = useDmRoom(id);
  const missing = query.error instanceof ApiError && query.error.status === 404;
  return (
    <View style={styles.fill}>
      <Header room={query.data} myId={myId} />
      {missing ? (
        <RoomNotFound />
      ) : (
        <QueryState query={query}>{(room) => <Room room={room} myId={myId} />}</QueryState>
      )}
    </View>
  );
}

export default function DmRoomScreen() {
  const params = useLocalSearchParams();
  const id = parseId(params.id);
  return (
    <Screen>
      <RoleGate role="USER" description="로그인하면 대화를 볼 수 있어요.">
        {id === null ? <RoomNotFound /> : <RoomScreen key={id} id={id} />}
      </RoleGate>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  title: { flex: 1, flexDirection: 'row', alignItems: 'baseline' },
  shrink: { flexShrink: 1 },
  info: { width: 44, height: 44 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
