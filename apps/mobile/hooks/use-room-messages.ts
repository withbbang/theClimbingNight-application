import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useFocusEffect } from 'expo-router';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAppActive } from '@/hooks/use-app-active';
import { dmKeys, useDmRoom } from '@/hooks/use-dm';
import { useDmSocketStatus } from '@/hooks/use-dm-socket-status';
import { useRole } from '@/hooks/use-role';
import { useSession } from '@/hooks/use-session';
import { useSubmit } from '@/hooks/use-submit';
import { ApiError } from '@/lib/api-error';
import { newClientMessageId } from '@/lib/client-message-id';
import { dmApi } from '@/lib/dm-api';
import { checkPendingDmImages } from '@/lib/dm-image-sender';
import {
  canSendBody,
  mergeMessages,
  nextLocalMessageId,
  type LocalMessage,
} from '@/lib/dm-messages';
import { dmSocket } from '@/lib/dm-socket';
import { setVisibleDmRoom, visibleDmRoom } from '@/lib/dm-visible-room';
import { notifyError, notifySuccess } from '@/lib/haptics';
import type { DmMessageResponse } from '@/types/api/dm';

/** 실시간 연결이 열려 있지 않은 동안 빈 곳을 채우는 주기. 열려 있으면 이벤트로 받는다. */
export const DM_FALLBACK_PULL_MS = 10_000;
/** 읽음 표시를 이 간격 안에서 하나로 묶는다. */
export const DM_READ_BATCH_MS = 1_000;
/** 읽음 보내기가 네트워크·서버 오류로 실패하면 이만큼 뒤에 다시 보낸다. 다 쓰면 멈춘다. */
const READ_RETRY_MS = [2_000, 4_000, 8_000];

/** 캐시에 두는 방 메시지. 오래된 순이고, 보내는 중·실패한 로컬 메시지가 맨 뒤에 붙는다. */
export interface RoomMessages {
  messages: LocalMessage[];
  /** 더 오래된 쪽을 부를 커서. 없으면 처음까지 다 받았다. */
  cursor: string | null;
  /**
   * 여기까지는 빈틈없이 받았다. 다시 연결되면 이 뒤를 `after`로 받는다.
   * REST 결과(첫 페이지·`after`)만 올린다. 이벤트는 늦거나 빠질 수 있어 올리지 않는다.
   */
  syncedId: number;
  /** syncedId를 맞춘 연결의 epoch(`dmSocket.epoch()`). 연결 밖에서 받았으면 0. */
  syncedEpoch: number;
}

function newestServerId(messages: LocalMessage[]) {
  let max = 0;
  for (const message of messages) {
    if (message.id > max) {
      max = message.id;
    }
  }
  return max;
}

/** 열린 연결의 epoch. 열려 있지 않으면 0. */
function openEpoch() {
  return dmSocket.status() === 'open' ? dmSocket.epoch() : 0;
}

/** 요청을 시작할 때 열려 있던 연결이 지금도 그대로인지. 그래야 그 사이 이벤트를 놓치지 않았다. */
function stillOpen(startEpoch: number) {
  return startEpoch !== 0 && openEpoch() === startEpoch;
}

/**
 * 요청을 기다리는 사이 이 방에 온 `dm.message.updated`의 마지막 값을 모은다. 응답은 그 이벤트보다 옛 상태일 수 있어
 * 응답을 캐시에 넣은 뒤 이 값을 다시 얹는다(이벤트가 더 늦게 보내졌으니 더 새 상태다).
 */
async function withRoomUpdates<T>(roomId: number, request: () => Promise<T>) {
  const updates = new Map<number, DmMessageResponse>();
  const off = dmSocket.onEvent((event) => {
    if (event.type === 'dm.message.updated' && event.data.roomId === roomId) {
      updates.set(event.data.message.id, event.data.message);
    }
  });
  try {
    const result = await request();
    return { result, updates: [...updates.values()] };
  } finally {
    off();
  }
}

/** 응답을 넣은 뒤 그 사이 온 바뀜을 다시 얹는다. 캐시에 없는 메시지는 끼워 넣지 않는다(이벤트와 같은 규칙). */
function reapply(messages: LocalMessage[], updates: DmMessageResponse[]) {
  if (updates.length === 0) {
    return messages;
  }
  const known = new Set(messages.map((message) => message.id));
  return mergeMessages(
    messages,
    updates.filter((message) => known.has(message.id)),
  );
}

/** 내 메시지를 모두에게 지운다. 성공하면 캐시의 그 메시지를 삭제 상태로 바꾼다. */
export function useDeleteDmMessage(roomId: number) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (messageId: number) => dmApi.remove(messageId).then(() => true),
    onSuccess: (_, messageId) => {
      notifySuccess();
      client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.map((message) =>
                message.id === messageId ? { ...message, status: 'DELETED', body: null } : message,
              ),
            }
          : prev,
      );
      void client.invalidateQueries({ queryKey: dmKeys.rooms });
    },
    onError: notifyError,
  });
  return { ...mutation, submit: useSubmit(mutation) };
}

/**
 * 방 하나의 메시지. 처음엔 최신 20개를 받고, 그 뒤 모든 변경은 캐시를 함수형으로 고친다
 * (실시간 이벤트는 `useDmRealtime`이, 빈 곳 채우기·이전 쪽·보내기는 이 훅이).
 * 빈 곳은 `syncedId` 뒤를 `after`로 받는다: 방에 들어올 때, 연결이 열릴 때, 연결이 없는 동안 10초마다.
 */
export function useRoomMessages(roomId: number) {
  const client = useQueryClient();
  const role = useRole();
  const session = useSession();
  const room = useDmRoom(roomId);
  const key = useMemo(() => dmKeys.messages(roomId), [roomId]);
  const [sendError, setSendError] = useState<Error | null>(null);

  // 캐시가 없어 이 훅이 첫 페이지를 받는다. 받자마자 또 빈 곳을 채우지 않는 데 쓴다.
  const fresh = useRef(client.getQueryData(key) === undefined);

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<RoomMessages> => {
      const startEpoch = openEpoch();
      // 응답을 기다리는 사이 온 이 방 이벤트. 캐시가 아직 없어 useDmRealtime이 버리니 여기서 모아 붙인다.
      const early: { created: boolean; message: DmMessageResponse }[] = [];
      const off = dmSocket.onEvent((event) => {
        if (
          (event.type === 'dm.message.created' || event.type === 'dm.message.updated') &&
          event.data.roomId === roomId
        ) {
          early.push({ created: event.type === 'dm.message.created', message: event.data.message });
        }
      });
      let page;
      try {
        page = await dmApi.messages(roomId, null);
      } finally {
        off();
      }
      const synced = stillOpen(startEpoch);
      // 보내는 중·실패 말풍선은 지킨다.
      let messages = mergeMessages(
        client.getQueryData<RoomMessages>(key)?.messages.filter((message) => message.id < 0) ?? [],
        page.items,
      );
      for (const { created, message } of early) {
        if (created) {
          messages = mergeMessages(messages, [message]);
        } else if (messages.some((item) => item.id === message.id)) {
          messages = mergeMessages(messages, [message]);
        }
      }
      return {
        messages,
        cursor: page.nextCursor,
        syncedId: newestServerId(page.items),
        syncedEpoch: synced ? startEpoch : 0,
      };
    },
    // 캐시가 생긴 뒤에는 다시 받지 않는다. ['dm'] 무효화가 와도 첫 페이지로 덮어쓰지 않는다.
    enabled: (q) => role !== null && q.state.data === undefined,
    staleTime: Infinity,
  });

  const update = useCallback(
    (change: (messages: LocalMessage[]) => LocalMessage[]) =>
      client.setQueryData<RoomMessages>(key, (prev) =>
        prev ? { ...prev, messages: change(prev.messages) } : prev,
      ),
    [client, key],
  );

  // --- 빈 곳 채우기 ---
  /**
   * 끊긴 사이 놓친 상태 변화(보낸 사람의 삭제, 신고·운영진 가림과 복원)를 고치려고 최신 페이지를 받아
   * 캐시에 이미 있는 메시지만 바꾼다. 새 메시지는 `after`가 빈틈없이 받으니 끼워 넣지 않고,
   * syncedId·syncedEpoch도 건드리지 않는다. DELETED는 mergeMessages가 끝 상태로 지킨다.
   * 제한: 최신 20개보다 옛 메시지의 상태 변화는 다시 받지 않는다(이전 쪽을 다시 불러도 이미 있는 id라 그대로다).
   */
  const refreshLatest = useCallback(async () => {
    try {
      const { result: page, updates } = await withRoomUpdates(roomId, () =>
        dmApi.messages(roomId, null),
      );
      update((messages) => {
        const known = new Set(messages.map((message) => message.id));
        return reapply(
          mergeMessages(
            messages,
            page.items.filter((item) => known.has(item.id)),
          ),
          updates,
        );
      });
    } catch {
      // 다음 연결·방 진입 때 다시 받는다.
    }
  }, [roomId, update]);

  const catchUpOnce = useCallback(async () => {
    const start = client.getQueryData<RoomMessages>(key);
    if (!start) {
      return;
    }
    const startEpoch = openEpoch();
    let after = start.syncedId;
    let received = start.syncedId;
    try {
      for (;;) {
        const { result: page, updates } = await withRoomUpdates(roomId, () =>
          dmApi.messagesAfter(roomId, after),
        );
        const newest = newestServerId(page.items);
        received = Math.max(received, newest);
        if (page.items.length > 0) {
          update((messages) => reapply(mergeMessages(messages, page.items), updates));
        }
        if (!page.nextCursor || page.items.length === 0) {
          break;
        }
        after = newest;
      }
    } catch {
      // 다음 연결·주기에 같은 자리부터 다시 받는다.
      return;
    }
    const synced = stillOpen(startEpoch);
    client.setQueryData<RoomMessages>(key, (prev) =>
      prev
        ? {
            ...prev,
            syncedId: Math.max(prev.syncedId, received),
            // 시작 때부터 같은 연결이 열려 있었으면 이 뒤는 이벤트로 빈틈없이 온다.
            syncedEpoch: synced ? startEpoch : prev.syncedEpoch,
          }
        : prev,
    );
  }, [client, key, roomId, update]);

  // 한 번에 하나만 돈다. 도는 중에 또 부르면(예: 받는 중에 연결이 열림) 끝난 뒤 한 번 더 돈다.
  // withLatest: 다시 연결·방 진입처럼 상태 이벤트를 놓쳤을 수 있을 때 최신 페이지도 받는다.
  const catching = useRef(false);
  const catchAgain = useRef(false);
  const latestAgain = useRef(false);
  // 앞으로 돌아와 다시 연결을 기다리느라 미뤄 둔 최신 페이지. 열리면 onOpen이, 끝내 안 열리면 첫 주기가 받는다.
  const latestOwed = useRef(false);
  const catchUp = useCallback(
    async (withLatest = false) => {
      latestAgain.current ||= withLatest;
      if (catching.current) {
        catchAgain.current = true;
        return;
      }
      catching.current = true;
      try {
        do {
          catchAgain.current = false;
          const latest = latestAgain.current;
          latestAgain.current = false;
          await catchUpOnce();
          // 올라간 사진은 위에서 서버 메시지로 로컬을 대신했으니, 남은 처리 중 사진만 묻는다(실패 이벤트를 놓쳤을 수 있다).
          // catchUp이 한 번에 하나만 돌아 같은 사진을 겹쳐 묻지 않는다.
          await checkPendingDmImages(client, roomId);
          if (latest) {
            latestOwed.current = false;
            await refreshLatest();
          }
        } while (catchAgain.current);
      } finally {
        catching.current = false;
      }
    },
    [catchUpOnce, client, refreshLatest, roomId],
  );

  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const appActive = useAppActive();
  const socketStatus = useDmSocketStatus();
  const socketOpen = socketStatus === 'open';

  const loaded = query.data !== undefined;
  const visible = focused && appActive;
  const receiving = loaded && visible;

  // 앱이 뒤로 갔다 오면 useDmRealtime이 연결을 다시 연다(뒤로 갈 때 닫음). 아래 효과가 이 값을 보고 다시 연결을 기다린다.
  const backgrounded = useRef(false);
  useEffect(() => {
    if (!appActive) {
      backgrounded.current = true;
    }
  }, [appActive]);

  // 보고 있는 방의 새 메시지 푸시는 배너를 띄우지 않는다.
  useEffect(() => {
    if (!visible) {
      return;
    }
    setVisibleDmRoom(roomId);
    return () => {
      // 다른 방 화면이 먼저 자기 id로 바꿨으면 그대로 둔다.
      if (visibleDmRoom() === roomId) {
        setVisibleDmRoom(null);
      }
    };
  }, [roomId, visible]);

  // 방에 들어오거나 포커스·앱이 돌아오면 비어 있던 사이와 놓친 상태 변화를 바로 받는다.
  useEffect(() => {
    if (!receiving) {
      return;
    }
    if (fresh.current) {
      fresh.current = false;
      // 방금 첫 페이지를 받았다. 열린 연결에서 맞췄거나 연결이 없으면(아래 주기가 받는다) 또 받지 않는다.
      const synced = client.getQueryData<RoomMessages>(key)?.syncedEpoch === dmSocket.epoch();
      if (dmSocket.status() !== 'open' || synced) {
        return;
      }
      void catchUp();
      return;
    }
    const resumed = backgrounded.current;
    backgrounded.current = false;
    // 앞으로 돌아온 참이면 곧 연결이 열리고 onOpen이 같은 일을 한다. 여기서도 받으면 after·최신 페이지가 두 번 나간다.
    if (resumed && dmSocket.status() !== 'open') {
      latestOwed.current = true;
      return;
    }
    void catchUp(true);
  }, [catchUp, client, key, receiving]);

  // 앞으로 돌아와 다시 연결을 기다렸는데 연결이 실패했으면(다음 시도까지 기다림) 주기를 기다리지 않고 바로 받는다.
  useEffect(() => {
    if (receiving && socketStatus === 'waiting' && latestOwed.current) {
      void catchUp(true);
    }
  }, [catchUp, receiving, socketStatus]);

  // 연결이 없는 동안만 주기로 받는다. 열려 있으면 이벤트로 온다.
  useEffect(() => {
    if (!receiving || socketOpen) {
      return;
    }
    const timer = setInterval(() => void catchUp(latestOwed.current), DM_FALLBACK_PULL_MS);
    return () => clearInterval(timer);
  }, [catchUp, receiving, socketOpen]);

  // --- 이전 메시지 ---
  const loadingOlder = useRef(false);
  const loadOlder = useCallback(() => {
    const cursor = client.getQueryData<RoomMessages>(key)?.cursor;
    if (!cursor || loadingOlder.current) {
      return;
    }
    loadingOlder.current = true;
    dmApi
      .messages(roomId, cursor)
      .then((page) =>
        client.setQueryData<RoomMessages>(key, (prev) =>
          prev
            ? {
                ...prev,
                messages: mergeMessages(prev.messages, page.items),
                cursor: page.nextCursor,
              }
            : prev,
        ),
      )
      .catch(() => {
        // 다시 위로 가면 같은 커서로 다시 부른다.
      })
      .finally(() => {
        loadingOlder.current = false;
      });
  }, [client, key, roomId]);

  // --- 보내기 ---
  const me = session.status === 'authenticated' ? session.tokens.user : null;
  const post = useCallback(
    (clientMessageId: string, body: string) => {
      dmApi.send(roomId, { clientMessageId, body }).then(
        (saved) => {
          update((messages) => mergeMessages(messages, [saved]));
          // 목록의 미리보기·순서를 고친다.
          void client.invalidateQueries({ queryKey: dmKeys.rooms });
        },
        (error: Error) => {
          update((messages) =>
            messages.map((message) =>
              message.id < 0 && message.clientMessageId === clientMessageId
                ? { ...message, local: 'failed' }
                : message,
            ),
          );
          setSendError(error);
          notifyError();
        },
      );
    },
    [client, roomId, update],
  );

  const send = useCallback(
    (text: string) => {
      const body = text.trim();
      if (!me || !canSendBody(body)) {
        return;
      }
      const clientMessageId = newClientMessageId();
      const local: LocalMessage = {
        id: nextLocalMessageId(),
        roomId,
        type: 'TEXT',
        sender: { id: me.id, nickname: me.nickname, avatarUrl: null },
        body,
        system: null,
        status: 'VISIBLE',
        clientMessageId,
        createdAt: new Date().toISOString(),
        image: null,
        local: 'sending',
      };
      setSendError(null);
      update((messages) => [...messages, local]);
      post(clientMessageId, body);
    },
    [me, post, roomId, update],
  );

  const retry = useCallback(
    (clientMessageId: string) => {
      const failed = client
        .getQueryData<RoomMessages>(key)
        ?.messages.find((message) => message.id < 0 && message.clientMessageId === clientMessageId);
      if (!failed?.body) {
        return;
      }
      setSendError(null);
      update((messages) =>
        messages.map((message) =>
          message.id === failed.id ? { ...message, local: 'sending' } : message,
        ),
      );
      // 같은 clientMessageId라 서버가 이미 받았어도 하나만 남는다.
      post(clientMessageId, failed.body);
    },
    [client, key, post, update],
  );

  const discard = useCallback(
    (clientMessageId: string) => {
      update((messages) =>
        messages.filter(
          (message) => !(message.id < 0 && message.clientMessageId === clientMessageId),
        ),
      );
      setSendError(null);
    },
    [update],
  );

  // --- 읽음 ---
  const lastRead = useRef(0);
  const myLastRead = room.data?.myLastReadMessageId ?? 0;
  useEffect(() => {
    lastRead.current = Math.max(lastRead.current, myLastRead);
  }, [myLastRead]);
  const pendingRead = useRef(0);
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 네트워크·서버 오류로 잇달아 실패한 수. 더 큰 id를 보거나 다시 연결되면 0으로.
  const readFailures = useRef(0);
  // 지금 readTimer가 실패 뒤 다시 보내기 예약인지. 방을 떠날 때 그 사이 더 본 게 없으면 보내지 않고 버린다.
  const readRetrying = useRef(false);
  // 실패해 다시 보내려고 기다리는 값.
  const retryTarget = useRef(0);
  const left = useRef(false);
  useEffect(() => {
    // 개발 빌드 StrictMode는 마운트·정리·마운트로 돈다.
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  const flushRead = useCallback(() => {
    readTimer.current = null;
    readRetrying.current = false;
    const target = pendingRead.current;
    // 나가거나 차단해 캐시에서 지운 방에는 보내지 않는다.
    if (target <= lastRead.current || client.getQueryData(key) === undefined) {
      return;
    }
    const before = lastRead.current;
    lastRead.current = target;
    dmApi.read(roomId, target).then(
      () => {
        readFailures.current = 0;
        // 연결이 열려 있으면 서버가 내 기기에도 dm.room.read를 보내고 useDmRealtime이 같은 키를 무효화한다.
        // 여기서도 하면 목록·배지를 두 번 받는다. 그 이벤트가 빠져도 다시 연결될 때 목록·배지를 다시 받는다.
        if (dmSocket.status() !== 'open') {
          void client.invalidateQueries({ queryKey: dmKeys.rooms });
          void client.invalidateQueries({ queryKey: dmKeys.unreadCount });
        }
      },
      (error: unknown) => {
        // 서버가 받지 않는 값(4xx)은 보낸 것으로 치고 버린다. 더 큰 id를 보면 그 값을 보낸다.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          return;
        }
        // 그 사이 더 새 값이 나갔으면 되돌리지 않는다.
        if (lastRead.current === target) {
          lastRead.current = before;
        }
        // 방을 떠났으면 다시 보내지 않는다. 이미 예약된 보내기가 있으면 그게 이 값까지 보내니 횟수를 쓰지 않는다.
        if (left.current || readTimer.current) {
          return;
        }
        const delay = READ_RETRY_MS[readFailures.current];
        if (delay === undefined) {
          return;
        }
        readFailures.current += 1;
        readRetrying.current = true;
        retryTarget.current = target;
        readTimer.current = setTimeout(flushRead, delay);
      },
    );
  }, [client, key, roomId]);

  const markSeen = useCallback(
    (id: number) => {
      if (id <= Math.max(lastRead.current, pendingRead.current)) {
        return;
      }
      pendingRead.current = id;
      readFailures.current = 0;
      // 화면이 가려졌거나 앱이 비활성이면 본 게 아니니 값만 기억하고, 돌아오면 보낸다.
      if (receiving) {
        // 재시도를 기다리는 중이면 그 지연(최대 8초) 대신 평소 1초 묶음으로 새 값을 보낸다.
        if (readRetrying.current && readTimer.current) {
          clearTimeout(readTimer.current);
          readTimer.current = null;
          readRetrying.current = false;
        }
        readTimer.current ??= setTimeout(flushRead, DM_READ_BATCH_MS);
      }
    },
    [flushRead, receiving],
  );

  // 다시 받기 시작하면 기억해 둔 값을 평소처럼 묶어 보낸다.
  useEffect(() => {
    if (receiving && pendingRead.current > lastRead.current) {
      readTimer.current ??= setTimeout(flushRead, DM_READ_BATCH_MS);
    }
  }, [flushRead, receiving]);

  // 연결이 (다시) 열리면 끊긴 사이를 받고, 못 보낸 읽음을 다시 보낸다(앱이 앞으로 돌아올 때도 열린다).
  useEffect(() => {
    if (!receiving) {
      return;
    }
    return dmSocket.onOpen(() => {
      void catchUp(true);
      readFailures.current = 0;
      if (pendingRead.current > lastRead.current) {
        readTimer.current ??= setTimeout(flushRead, DM_READ_BATCH_MS);
      }
    });
  }, [catchUp, flushRead, receiving]);

  // 방을 떠날 때 묶어 둔 읽음이 있으면 바로 보낸다. 실패한 값만 남은 다시 보내기 예약은 취소만 한다.
  useEffect(
    () => () => {
      if (readTimer.current) {
        clearTimeout(readTimer.current);
        if (readRetrying.current && pendingRead.current <= retryTarget.current) {
          readTimer.current = null;
          readRetrying.current = false;
          return;
        }
        // forgetDmRoom으로 캐시가 지워졌으면 flushRead가 보내지 않는다.
        flushRead();
      }
    },
    [flushRead],
  );

  const messages = query.data?.messages ?? [];
  // 실패 문구는 보내지 못한 말풍선이 있는 동안만 보인다. 다시 보내기·삭제뿐 아니라 그 메시지가 이벤트·빈 곳 채우기로
  // 서버에 있던 것으로 확인돼 말풍선이 사라져도 함께 지운다. 사진 실패는 말풍선이 따로 보여 주니 세지 않는다.
  const hasFailed = messages.some(
    (message) => message.local === 'failed' && !message.localImage,
  );

  return {
    query,
    messages,
    loadOlder,
    hasOlder: !!query.data?.cursor,
    isLoading: query.isPending,
    error: query.error,
    send,
    retry,
    discard,
    sendError: hasFailed ? sendError : null,
    markSeen,
  };
}
