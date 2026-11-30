import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useFocusEffect } from 'expo-router';

import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAppActive } from '@/hooks/use-app-active';
import { dmKeys, useDmRoom } from '@/hooks/use-dm';
import { DM_POLL_MS } from '@/hooks/use-dm-polling';
import { useRole } from '@/hooks/use-role';
import { useSession } from '@/hooks/use-session';
import { useSubmit } from '@/hooks/use-submit';
import { newClientMessageId } from '@/lib/client-message-id';
import { dmApi } from '@/lib/dm-api';
import { canSendBody, mergeMessages, type LocalMessage } from '@/lib/dm-messages';
import { notifyError, notifySuccess } from '@/lib/haptics';

/** 새 메시지를 받는 임시 주기. 03에서 WebSocket 이벤트로 바뀐다. */
export const DM_PULL_MS = 3_000;
/** 읽음 표시를 이 간격 안에서 하나로 묶는다. */
export const DM_READ_BATCH_MS = 1_000;

/** 캐시에 두는 방 메시지. 오래된 순이고, 보내는 중·실패한 로컬 메시지가 맨 뒤에 붙는다. */
export interface RoomMessages {
  messages: LocalMessage[];
  /** 더 오래된 쪽을 부를 커서. 없으면 처음까지 다 받았다. */
  cursor: string | null;
  /** 여기까지는 빈틈없이 받았다. 다시 연결되면 이 뒤를 `after`로 받는다. */
  syncedId: number;
  /** syncedId를 맞춘 연결의 epoch(`dmSocket.epoch()`). 연결 밖에서 받았으면 0. */
  syncedEpoch: number;
}

// 보내는 중 말풍선의 임시 id. 서버 id와 겹치지 않게 음수로 내려간다.
let nextLocalId = -1;

function newestServerId(messages: LocalMessage[]) {
  let max = 0;
  for (const message of messages) {
    if (message.id > max) {
      max = message.id;
    }
  }
  return max;
}

function oldestId(items: { id: number }[]) {
  let min = Infinity;
  for (const item of items) {
    min = Math.min(min, item.id);
  }
  return min;
}

/**
 * 이미 받은 메시지의 상태(보낸 사람의 삭제, 신고로 자동 가림, 운영진 숨김)를 고치려고 최신 페이지를 다시 받는다.
 * 캐시에 있는 메시지만 바꾼다. 새 메시지는 받기(after)가 빈틈없이 이어 받는다.
 * 03에서 메시지 상태 이벤트로 바뀌는 임시 처리다.
 */
export async function refreshLatestMessages(client: QueryClient, roomId: number) {
  try {
    const page = await dmApi.messages(roomId, null);
    const incoming = new Map(page.items.map((item) => [item.id, item]));
    client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
      prev
        ? {
            ...prev,
            messages: mergeMessages(
              prev.messages,
              prev.messages.flatMap((message) => {
                const fresh = incoming.get(message.id);
                return fresh ? [fresh] : [];
              }),
            ),
          }
        : prev,
    );
  } catch {
    // 다음 주기에 다시 받는다.
  }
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
 * 방 하나의 메시지. 처음엔 최신 20개, 위로 가면 이전 쪽을 붙이고, 포커스·앱 활성 중에는
 * 3초마다 받은 최대 id 뒤를 받는다. 받기는 이 훅 안에만 있어 03에서 이 안만 바꾼다.
 */
export function useRoomMessages(roomId: number) {
  const client = useQueryClient();
  const role = useRole();
  const session = useSession();
  const room = useDmRoom(roomId);
  const key = useMemo(() => dmKeys.messages(roomId), [roomId]);
  const [sendError, setSendError] = useState<Error | null>(null);

  // 이미 받아 둔 방에 다시 들어오면 비어 있던 사이를 바로 받는다.
  const pulledOnce = useRef(client.getQueryData(key) !== undefined);

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<RoomMessages> => {
      const page = await dmApi.messages(roomId, null);
      // 이름 바꾸기·초대 등으로 다시 받으면 이미 받은 것·로컬 메시지·커서를 지킨다.
      const existing = client.getQueryData<RoomMessages>(key);
      // 첫 페이지가 꽉 찼는데 모두 가진 것보다 새로우면 사이가 비었을 수 있다(id는 방마다 이어지지 않아 알 수 없다).
      // 빈틈을 건너 이어 붙이지 않고 첫 페이지부터 새로 시작한다. 이전 쪽은 커서로 다시 받는다.
      const gap =
        existing !== undefined &&
        page.nextCursor !== null &&
        oldestId(page.items) > newestServerId(existing.messages);
      return existing && !gap
        ? {
            ...existing,
            messages: mergeMessages(existing.messages, page.items),
          }
        : {
            messages: mergeMessages(
              existing?.messages.filter((message) => message.id < 0) ?? [],
              page.items,
            ),
            cursor: page.nextCursor,
            syncedId: newestServerId(page.items),
            syncedEpoch: 0,
          };
    },
    enabled: role !== null,
    // 새 메시지는 조회로 받는다. 첫 페이지를 다시 받는 건 무효화될 때뿐이다.
    staleTime: Infinity,
  });

  const update = useCallback(
    (change: (messages: LocalMessage[]) => LocalMessage[]) =>
      client.setQueryData<RoomMessages>(key, (prev) =>
        prev ? { ...prev, messages: change(prev.messages) } : prev,
      ),
    [client, key],
  );

  // --- 받기 ---
  const pulling = useRef(false);
  const pull = useCallback(async () => {
    if (pulling.current) {
      return;
    }
    pulling.current = true;
    try {
      for (;;) {
        const current = client.getQueryData<RoomMessages>(key);
        if (!current) {
          return;
        }
        const page = await dmApi.messagesAfter(roomId, newestServerId(current.messages));
        if (page.items.length > 0) {
          update((messages) => mergeMessages(messages, page.items));
        }
        if (!page.nextCursor || page.items.length === 0) {
          return;
        }
      }
    } catch {
      // 다음 주기에 같은 자리부터 다시 받는다.
    } finally {
      pulling.current = false;
    }
  }, [client, key, roomId, update]);

  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const appActive = useAppActive();

  const loaded = query.data !== undefined;
  const receiving = loaded && focused && appActive;

  useEffect(() => {
    if (!receiving) {
      return;
    }
    // 방금 첫 페이지를 받았으면 바로 또 받지 않는다. 포커스·앱이 돌아온 때는 바로 한 번 받는다.
    if (pulledOnce.current) {
      void pull();
    }
    pulledOnce.current = true;
    const timer = setInterval(() => void pull(), DM_PULL_MS);
    return () => clearInterval(timer);
  }, [pull, receiving]);

  // 방 정보와 같은 15초 주기로 받은 메시지의 상태를 고친다(임시, 03에서 상태 이벤트로 바뀐다).
  // 쿼리 무효화로 하지 않는다. 함수형 갱신으로 받는 중인 메시지·로컬 메시지를 지킨다.
  useEffect(() => {
    if (!receiving) {
      return;
    }
    const timer = setInterval(() => void refreshLatestMessages(client, roomId), DM_POLL_MS);
    return () => clearInterval(timer);
  }, [client, receiving, roomId]);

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
            ? { ...prev, messages: mergeMessages(prev.messages, page.items), cursor: page.nextCursor }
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
        id: nextLocalId--,
        roomId,
        type: 'TEXT',
        sender: { id: me.id, nickname: me.nickname, avatarUrl: null },
        body,
        system: null,
        status: 'VISIBLE',
        clientMessageId,
        createdAt: new Date().toISOString(),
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

  const flushRead = useCallback(() => {
    readTimer.current = null;
    const target = pendingRead.current;
    // 나가거나 차단해 캐시에서 지운 방에는 보내지 않는다.
    if (target <= lastRead.current || client.getQueryData(key) === undefined) {
      return;
    }
    const before = lastRead.current;
    lastRead.current = target;
    dmApi.read(roomId, target).then(
      () => {
        void client.invalidateQueries({ queryKey: dmKeys.rooms });
        void client.invalidateQueries({ queryKey: dmKeys.unreadCount });
      },
      () => {
        // 보낼 값은 남겨 두고, 받기 주기마다 다시 보낸다(아래 효과). 그 사이 더 새 값이 나갔으면 되돌리지 않는다.
        if (lastRead.current === target) {
          lastRead.current = before;
        }
      },
    );
  }, [client, key, roomId]);

  const markSeen = useCallback(
    (id: number) => {
      if (id <= Math.max(lastRead.current, pendingRead.current)) {
        return;
      }
      pendingRead.current = id;
      // 화면이 가려졌거나 앱이 비활성이면 본 게 아니니 값만 기억하고, 돌아오면 보낸다.
      if (receiving) {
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

  // 읽음 보내기가 실패했으면 새 메시지가 없어도 3초 주기마다 다시 묶어 보낸다.
  useEffect(() => {
    if (!receiving) {
      return;
    }
    const timer = setInterval(() => {
      if (!readTimer.current && pendingRead.current > lastRead.current) {
        readTimer.current = setTimeout(flushRead, DM_READ_BATCH_MS);
      }
    }, DM_PULL_MS);
    return () => clearInterval(timer);
  }, [flushRead, receiving]);

  // 방을 떠날 때 묶어 둔 읽음이 있으면 바로 보낸다.
  useEffect(
    () => () => {
      if (readTimer.current) {
        clearTimeout(readTimer.current);
        // forgetDmRoom으로 캐시가 지워졌으면 flushRead가 보내지 않는다.
        flushRead();
      }
    },
    [flushRead],
  );

  return {
    query,
    messages: query.data?.messages ?? [],
    loadOlder,
    hasOlder: !!query.data?.cursor,
    isLoading: query.isPending,
    error: query.error,
    send,
    retry,
    discard,
    sendError,
    markSeen,
  };
}
