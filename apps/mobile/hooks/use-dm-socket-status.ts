import { useSyncExternalStore } from 'react';

import { dmSocket, type DmSocketStatus } from '@/lib/dm-socket';

/** DM 실시간 연결 상태. 열려 있지 않은 동안만 임시 조회를 돌리는 데 쓴다. */
export function useDmSocketStatus(): DmSocketStatus {
  return useSyncExternalStore(dmSocket.subscribe, dmSocket.status);
}
