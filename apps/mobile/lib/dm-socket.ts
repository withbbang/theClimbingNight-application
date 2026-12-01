import { config } from '@/lib/config';
import { dmApi } from '@/lib/dm-api';
import type { DmEvent } from '@/types/api/dm-events';

export type DmSocketStatus = 'idle' | 'connecting' | 'open' | 'waiting';

export interface DmSocket {
  start(): void;
  stop(): void;
  status(): DmSocketStatus;
  /** 연결이 열릴 때마다 1씩 늘어난다. 끊겼다 다시 열렸는지 알아보는 데 쓴다. */
  epoch(): number;
  subscribe(listener: () => void): () => void;
  onEvent(cb: (event: DmEvent) => void): () => void;
  onOpen(cb: (epoch: number) => void): () => void;
}

interface Deps {
  fetchTicket: () => Promise<{ ticket: string }>;
  socketUrl: (ticket: string) => string;
  WebSocketImpl?: typeof WebSocket;
}

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 16000, 30000];
/**
 * 서버가 연결 수 초과로 가장 오래된 연결을 닫을 때 쓰는 코드. 바로 다시 붙으면 다른 기기의 연결을 밀어내며
 * 끝없이 돌므로 다음 `start()`(앱이 앞으로 돌아옴·다시 로그인)까지 다시 연결하지 않는다.
 */
const EVICTED_CLOSE_CODE = 4001;
/** 서버는 25초마다 ping을 보낸다. 이만큼 아무것도 못 받으면 끊긴 것으로 본다. */
const SILENCE_LIMIT_MS = 60_000;

/**
 * 받을 이벤트 종류. `DmEvent`의 type을 모두 키로 가져야 컴파일되므로, 이벤트를 늘리고 여기를 빠뜨려
 * 연결이 그 이벤트를 조용히 버리는 일이 없다.
 */
const KNOWN_EVENT_TYPES: Record<DmEvent['type'], true> = {
  'dm.message.created': true,
  'dm.message.updated': true,
  'dm.room.read': true,
  'dm.room.updated': true,
  'dm.image.failed': true,
};

export const DM_EVENT_TYPES = Object.keys(KNOWN_EVENT_TYPES) as DmEvent['type'][];

const EVENT_TYPES: ReadonlySet<string> = new Set(DM_EVENT_TYPES);

function parseEvent(raw: unknown): DmEvent | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const type = (parsed as { type?: unknown }).type;
    if (typeof type !== 'string' || !EVENT_TYPES.has(type)) return null;
    return parsed as DmEvent;
  } catch {
    return null;
  }
}

/** 콜백 하나가 던져도 나머지와 연결 루프는 계속 돈다. */
function safeEach<T>(items: Set<T>, call: (item: T) => void) {
  [...items].forEach((item) => {
    try {
      call(item);
    } catch (e) {
      console.warn('dm-socket 콜백 오류', e);
    }
  });
}

export function createDmSocket(deps: Deps): DmSocket {
  const Impl = deps.WebSocketImpl ?? WebSocket;
  let status: DmSocketStatus = 'idle';
  let epoch = 0;
  let running = false;
  /** start·stop마다 늘려서 지난 티켓 요청·연결의 뒤늦은 응답을 버린다. */
  let generation = 0;
  let attempt = 0;
  let current: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const eventCbs = new Set<(event: DmEvent) => void>();
  const openCbs = new Set<(epoch: number) => void>();

  const setStatus = (next: DmSocketStatus) => {
    if (status === next) return;
    status = next;
    safeEach(listeners, (l) => l());
  };

  const clearTimers = () => {
    if (retryTimer) clearTimeout(retryTimer);
    if (silenceTimer) clearTimeout(silenceTimer);
    retryTimer = null;
    silenceTimer = null;
  };

  const detach = (ws: WebSocket) => {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
  };

  /**
   * 이 연결을 버린다. 연결 중(CONNECTING)에 close()하면 Android 네이티브가 무시하므로
   * (연결 맵 등록이 onOpen 시점), 열리는 즉시 닫도록 onopen만 남긴다.
   */
  const discard = (ws: WebSocket) => {
    detach(ws);
    if (ws.readyState === 0) {
      ws.onopen = () => ws.close();
      return;
    }
    try {
      ws.close();
    } catch {
      // 이미 닫힌 연결이다.
    }
  };

  const scheduleRetry = (gen: number) => {
    if (gen !== generation) return;
    clearTimers();
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    attempt += 1;
    // 타이머를 먼저 건다. 구독자가 던져도 재시도는 이어져야 한다.
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect(gen);
    }, delay);
    setStatus('waiting');
  };

  const armSilenceTimer = (ws: WebSocket, gen: number) => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      silenceTimer = null;
      if (gen !== generation || current !== ws) return;
      current = null;
      discard(ws);
      scheduleRetry(gen);
    }, SILENCE_LIMIT_MS);
  };

  const connect = async (gen: number) => {
    setStatus('connecting');
    let ticket: string;
    try {
      ({ ticket } = await deps.fetchTicket());
    } catch {
      scheduleRetry(gen);
      return;
    }
    if (gen !== generation) return;
    let ws: WebSocket;
    try {
      ws = new Impl(deps.socketUrl(ticket));
    } catch {
      scheduleRetry(gen);
      return;
    }
    current = ws;
    const down = (e?: { code?: number }) => {
      if (current !== ws) return;
      detach(ws);
      current = null;
      if (e?.code === EVICTED_CLOSE_CODE) {
        // stop()처럼 멈춘다. running을 내려야 다음 start()가 다시 연결한다.
        running = false;
        generation += 1;
        clearTimers();
        setStatus('idle');
        return;
      }
      scheduleRetry(gen);
    };
    ws.onopen = () => {
      if (current !== ws) return;
      attempt = 0;
      epoch += 1;
      armSilenceTimer(ws, gen);
      setStatus('open');
      safeEach(openCbs, (cb) => cb(epoch));
    };
    ws.onmessage = (e) => {
      if (current !== ws) return;
      armSilenceTimer(ws, gen);
      const event = parseEvent(e.data);
      if (event) safeEach(eventCbs, (cb) => cb(event));
    };
    ws.onclose = (e) => down(e);
    ws.onerror = () => down();
  };

  const add = <T>(set: Set<T>, item: T) => {
    set.add(item);
    return () => {
      set.delete(item);
    };
  };

  return {
    start() {
      if (running) return;
      running = true;
      generation += 1;
      attempt = 0;
      void connect(generation);
    },
    stop() {
      if (!running) return;
      running = false;
      generation += 1;
      clearTimers();
      const ws = current;
      current = null;
      if (ws) discard(ws);
      setStatus('idle');
    },
    status: () => status,
    epoch: () => epoch,
    subscribe: (listener) => add(listeners, listener),
    onEvent: (cb) => add(eventCbs, cb),
    onOpen: (cb) => add(openCbs, cb),
  };
}

export const dmSocket = createDmSocket({
  fetchTicket: dmApi.wsTicket,
  socketUrl: (t) =>
    config.apiUrl.replace(/^http/, 'ws') + '/api/v1/dm/ws?ticket=' + encodeURIComponent(t),
});
