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
/** 서버는 25초마다 ping을 보낸다. 이만큼 아무것도 못 받으면 끊긴 것으로 본다. */
const SILENCE_LIMIT_MS = 60_000;

const EVENT_TYPES: ReadonlySet<string> = new Set([
  'dm.message.created',
  'dm.message.updated',
  'dm.room.read',
  'dm.room.updated',
]);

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
    listeners.forEach((l) => l());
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

  const scheduleRetry = (gen: number) => {
    if (gen !== generation) return;
    clearTimers();
    setStatus('waiting');
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    attempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect(gen);
    }, delay);
  };

  const armSilenceTimer = (ws: WebSocket, gen: number) => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      silenceTimer = null;
      if (gen !== generation || current !== ws) return;
      detach(ws);
      current = null;
      try {
        ws.close();
      } catch {
        // 이미 닫힌 연결이다.
      }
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
    const down = () => {
      if (current !== ws) return;
      detach(ws);
      current = null;
      scheduleRetry(gen);
    };
    ws.onopen = () => {
      if (current !== ws) return;
      attempt = 0;
      epoch += 1;
      armSilenceTimer(ws, gen);
      setStatus('open');
      openCbs.forEach((cb) => cb(epoch));
    };
    ws.onmessage = (e) => {
      if (current !== ws) return;
      armSilenceTimer(ws, gen);
      const event = parseEvent(e.data);
      if (event) eventCbs.forEach((cb) => cb(event));
    };
    ws.onclose = down;
    ws.onerror = down;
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
      if (ws) {
        detach(ws);
        try {
          ws.close();
        } catch {
          // 이미 닫힌 연결이다.
        }
      }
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
