import { useEffect } from 'react';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useAppActive } from '@/hooks/use-app-active';
import { dmKeys } from '@/hooks/use-dm';
import { useSession } from '@/hooks/use-session';
import { applyDmEvent } from '@/lib/dm-events';
import { dmSocket } from '@/lib/dm-socket';
import { sessionStore } from '@/lib/session-store';

/** 이벤트가 부른 무효화를 이 간격 안에서 키마다 한 번으로 묶는다. */
export const DM_INVALIDATE_BATCH_MS = 1_000;

/**
 * 로그인했고 앱이 앞에 있는 동안 DM 연결을 유지하고, 받은 이벤트를 캐시에 반영한다.
 * 루트 레이아웃에서 한 번만 부른다.
 */
export function useDmRealtime() {
  const client = useQueryClient();
  const session = useSession();
  const appActive = useAppActive();
  const myId = session.status === 'authenticated' ? session.tokens.user.id : null;
  // 같은 사람이 다시 로그인해도 세션이 바뀌었으니 새 티켓으로 다시 연결한다.
  const generation = sessionStore.getGeneration();

  useEffect(() => {
    if (myId === null || !appActive) {
      return;
    }
    dmSocket.start();
    return () => dmSocket.stop();
  }, [appActive, generation, myId]);

  useEffect(() => {
    if (myId === null) {
      return;
    }
    const pending = new Map<string, QueryKey>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      const keys = [...pending.values()];
      pending.clear();
      for (const queryKey of keys) {
        void client.invalidateQueries({ queryKey });
      }
    };
    const invalidate = (key: QueryKey) => {
      pending.set(JSON.stringify(key), key);
      timer ??= setTimeout(flush, DM_INVALIDATE_BATCH_MS);
    };
    const offEvent = dmSocket.onEvent((event) =>
      applyDmEvent(client, event, { myId, epoch: dmSocket.epoch(), invalidate }),
    );
    // 연결이 없던 사이의 새 메시지·읽음·방 변경을 목록·배지·방 정보에 맞춘다.
    // 방 정보는 접두사로 무효화해 화면에 떠 있는 방만 다시 받는다(안 읽은 사람 수·이름·멤버).
    const offOpen = dmSocket.onOpen(() => {
      void client.invalidateQueries({ queryKey: dmKeys.rooms });
      void client.invalidateQueries({ queryKey: dmKeys.unreadCount });
      void client.invalidateQueries({ queryKey: dmKeys.roomPrefix });
    });
    return () => {
      offEvent();
      offOpen();
      // 로그아웃·사용자 바뀜이면 앞 세션의 무효화는 버린다.
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [client, myId]);
}
