import { useEffect } from 'react';

import { useIsFocused } from 'expo-router';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useAppActive } from '@/hooks/use-app-active';
import { useDmSocketStatus } from '@/hooks/use-dm-socket-status';

/** 실시간 연결이 열려 있지 않은 동안 목록·배지를 다시 받는 주기. */
export const DM_FALLBACK_POLL_MS = 30_000;

/**
 * 화면이 포커스를 가지고 앱이 앞에 있고 실시간 연결이 열려 있지 않은 동안에만 주기마다 다시 조회한다.
 * 연결이 열려 있으면 이벤트가 무효화한다.
 */
export function useDmPolling(keys: readonly QueryKey[], enabled = true) {
  const client = useQueryClient();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const socketOpen = useDmSocketStatus() === 'open';
  const active = enabled && focused && appActive && !socketOpen;

  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => {
      for (const queryKey of keys) {
        void client.invalidateQueries({ queryKey });
      }
    }, DM_FALLBACK_POLL_MS);
    return () => clearInterval(timer);
  }, [active, client, keys]);
}
