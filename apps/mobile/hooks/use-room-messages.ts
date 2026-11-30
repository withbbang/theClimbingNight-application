import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useFocusEffect } from 'expo-router';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { dmKeys, useDmRoom } from '@/hooks/use-dm';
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
      return existing
        ? { messages: mergeMessages(existing.messages, page.items), cursor: existing.cursor }
        : { messages: mergeMessages([], page.items), cursor: page.nextCursor };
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
  const [appActive, setAppActive] = useState(true);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setAppActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);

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
            ? { messages: mergeMessages(prev.messages, page.items), cursor: page.nextCursor }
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
        (saved) => update((messages) => mergeMessages(messages, [saved])),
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
    [roomId, update],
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
    if (target <= lastRead.current) {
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
        // 다음에 보이는 메시지에서 다시 보낸다.
        lastRead.current = before;
        pendingRead.current = before;
      },
    );
  }, [client, roomId]);

  const markSeen = useCallback(
    (id: number) => {
      if (id <= Math.max(lastRead.current, pendingRead.current)) {
        return;
      }
      pendingRead.current = id;
      readTimer.current ??= setTimeout(flushRead, DM_READ_BATCH_MS);
    },
    [flushRead],
  );

  // 방을 떠날 때 묶어 둔 읽음이 있으면 바로 보낸다.
  useEffect(
    () => () => {
      if (readTimer.current) {
        clearTimeout(readTimer.current);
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
