import { useEffect } from 'react';

import { useIsFocused } from 'expo-router';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useAppActive } from '@/hooks/use-app-active';

/** 임시 조회 주기. 03에서 WebSocket 이벤트로 바뀐다. */
export const DM_POLL_MS = 15_000;

/** 화면이 포커스를 가지고 앱이 앞에 있는 동안에만 주기마다 다시 조회한다. */
export function useDmPolling(keys: readonly QueryKey[], enabled = true) {
  const client = useQueryClient();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const active = enabled && focused && appActive;

  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => {
      for (const queryKey of keys) {
        void client.invalidateQueries({ queryKey });
      }
    }, DM_POLL_MS);
    return () => clearInterval(timer);
  }, [active, client, keys]);
}
