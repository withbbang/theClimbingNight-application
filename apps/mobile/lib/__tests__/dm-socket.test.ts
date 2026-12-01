import { createDmSocket, DM_EVENT_TYPES, type DmSocket } from '@/lib/dm-socket';
import { FakeWebSocket, FakeWebSocketImpl } from '@/test-utils/fake-websocket';
import type { DmEvent } from '@/types/api/dm-events';

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const advance = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
};

describe('dm-socket', () => {
  let fetchTicket: jest.Mock;
  let socket: DmSocket;

  beforeEach(() => {
    jest.useFakeTimers();
    FakeWebSocket.reset();
    fetchTicket = jest.fn().mockResolvedValue({ ticket: 't 1' });
    socket = createDmSocket({
      fetchTicket,
      socketUrl: (t) => `ws://host/api/v1/dm/ws?ticket=${encodeURIComponent(t)}`,
      WebSocketImpl: FakeWebSocketImpl,
    });
  });

  afterEach(() => {
    socket.stop();
    jest.useRealTimers();
  });

  const startAndOpen = async () => {
    socket.start();
    await flush();
    FakeWebSocket.last().open();
  };

  it('does not connect before start', async () => {
    await flush();
    expect(socket.status()).toBe('idle');
    expect(fetchTicket).not.toHaveBeenCalled();
  });

  it('connects with the ticket and reports open with epoch 1', async () => {
    const onOpen = jest.fn();
    socket.onOpen(onOpen);

    socket.start();
    expect(socket.status()).toBe('connecting');
    await flush();
    expect(FakeWebSocket.last().url).toBe('ws://host/api/v1/dm/ws?ticket=t%201');
    FakeWebSocket.last().open();

    expect(socket.status()).toBe('open');
    expect(socket.epoch()).toBe(1);
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('notifies subscribers when the status changes', async () => {
    const listener = jest.fn();
    const off = socket.subscribe(listener);
    await startAndOpen();
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    off();
    FakeWebSocket.last().close(4000);
    expect(listener).not.toHaveBeenCalled();
  });

  it('retries after 1, 2, 4, 8, 16, 30, 30 seconds', async () => {
    socket.start();
    await flush();
    const delays = [1, 2, 4, 8, 16, 30, 30];
    for (const [i, d] of delays.entries()) {
      expect(FakeWebSocket.instances).toHaveLength(i + 1);
      FakeWebSocket.last().close(1006);
      expect(socket.status()).toBe('waiting');
      await advance(d * 1000 - 1);
      expect(FakeWebSocket.instances).toHaveLength(i + 1);
      await advance(1);
      await flush();
    }
    expect(FakeWebSocket.instances).toHaveLength(delays.length + 1);
  });

  it('starts again from 1 second after a connection opened', async () => {
    socket.start();
    await flush();
    FakeWebSocket.last().close(1006);
    await advance(1000);
    await flush();
    FakeWebSocket.last().close(1006);
    await advance(2000);
    await flush();
    FakeWebSocket.last().open();
    expect(socket.epoch()).toBe(1);
    FakeWebSocket.last().close(4000);
    await advance(1000);
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(4);
    FakeWebSocket.last().open();
    expect(socket.epoch()).toBe(2);
  });

  it('retries on the same schedule when the ticket request fails', async () => {
    fetchTicket.mockRejectedValue(new Error('401'));
    socket.start();
    await flush();
    expect(socket.status()).toBe('waiting');
    expect(fetchTicket).toHaveBeenCalledTimes(1);
    await advance(1000);
    await flush();
    expect(fetchTicket).toHaveBeenCalledTimes(2);
    await advance(1999);
    expect(fetchTicket).toHaveBeenCalledTimes(2);
    await advance(1);
    await flush();
    expect(fetchTicket).toHaveBeenCalledTimes(3);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('closes and reconnects after 60 seconds of silence', async () => {
    await startAndOpen();
    const first = FakeWebSocket.last();
    await advance(59_999);
    expect(socket.status()).toBe('open');
    await advance(1);
    expect(first.readyState).toBe(3);
    expect(socket.status()).toBe('waiting');
    await advance(1000);
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('resets the silence timer on every received frame', async () => {
    await startAndOpen();
    await advance(50_000);
    FakeWebSocket.last().message({ type: 'ping' });
    await advance(50_000);
    expect(socket.status()).toBe('open');
    await advance(10_000);
    expect(socket.status()).toBe('waiting');
  });

  it('does not pass ping to event listeners', async () => {
    const onEvent = jest.fn();
    socket.onEvent(onEvent);
    await startAndOpen();
    FakeWebSocket.last().message({ type: 'ping' });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('passes known events and drops unknown types and broken JSON', async () => {
    const events: DmEvent[] = [];
    socket.onEvent((e) => events.push(e));
    await startAndOpen();
    const ws = FakeWebSocket.last();
    ws.message({ type: 'dm.room.updated', data: { roomId: 3 } });
    ws.message({ type: 'something.else', data: {} });
    ws.message('{not json');
    ws.message('null');
    ws.message({ type: 'dm.room.read', data: { roomId: 3, userId: 2, lastReadMessageId: 9 } });
    expect(events).toEqual([
      { type: 'dm.room.updated', data: { roomId: 3 } },
      { type: 'dm.room.read', data: { roomId: 3, userId: 2, lastReadMessageId: 9 } },
    ]);
    expect(socket.status()).toBe('open');
  });

  it('passes every event type the server sends', async () => {
    // given
    const all: DmEvent[] = [
      { type: 'dm.message.created', data: { roomId: 3, message: {} as never } },
      { type: 'dm.message.updated', data: { roomId: 3, message: {} as never } },
      { type: 'dm.room.read', data: { roomId: 3, userId: 2, lastReadMessageId: 9 } },
      { type: 'dm.room.updated', data: { roomId: 3 } },
      { type: 'dm.image.failed', data: { roomId: 3, mediaId: 11, clientMessageId: 'c1' } },
    ];
    const events: DmEvent[] = [];
    socket.onEvent((e) => events.push(e));
    await startAndOpen();

    // when
    all.forEach((e) => FakeWebSocket.last().message(e));

    // then
    expect(events).toEqual(all);
    expect(new Set(all.map((e) => e.type))).toEqual(new Set(DM_EVENT_TYPES));
  });

  it('stops listening after unsubscribing from events', async () => {
    const onEvent = jest.fn();
    const off = socket.onEvent(onEvent);
    await startAndOpen();
    off();
    FakeWebSocket.last().message({ type: 'dm.room.updated', data: { roomId: 1 } });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('does not reconnect after stop even when the close event arrives', async () => {
    await startAndOpen();
    socket.stop();
    expect(socket.status()).toBe('idle');
    expect(FakeWebSocket.last().readyState).toBe(3);
    await advance(120_000);
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket.status()).toBe('idle');
  });

  it('cancels a pending retry on stop', async () => {
    socket.start();
    await flush();
    FakeWebSocket.last().close(1006);
    socket.stop();
    await advance(60_000);
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('ignores a ticket that arrives after stop', async () => {
    let resolve: (v: { ticket: string }) => void = () => {};
    fetchTicket.mockReturnValue(new Promise((r) => (resolve = r)));
    socket.start();
    socket.stop();
    resolve({ ticket: 'late' });
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(socket.status()).toBe('idle');
  });

  it('can start again after stop and ignores duplicate starts', async () => {
    socket.start();
    socket.start();
    await flush();
    expect(fetchTicket).toHaveBeenCalledTimes(1);
    socket.stop();
    socket.start();
    await flush();
    expect(fetchTicket).toHaveBeenCalledTimes(2);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('does not stack frames of the old connection after reconnecting', async () => {
    const onEvent = jest.fn();
    socket.onEvent(onEvent);
    await startAndOpen();
    const old = FakeWebSocket.last();
    old.close(1006);
    await advance(1000);
    await flush();
    FakeWebSocket.last().open();
    old.message({ type: 'dm.room.updated', data: { roomId: 1 } });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('stays idle after being evicted for too many connections until the next start', async () => {
    // given
    await startAndOpen();

    // when
    // 서버가 연결 수 초과로 가장 오래된 이 연결을 닫았다. 곧바로 다시 붙으면 다른 기기를 밀어내며 돈다.
    FakeWebSocket.last().close(4001);
    await advance(120_000);
    await flush();

    // then
    expect(socket.status()).toBe('idle');
    expect(FakeWebSocket.instances).toHaveLength(1);

    // when
    // 앱이 앞으로 돌아오거나 다시 로그인하면 다시 연결한다.
    socket.start();
    await flush();

    // then
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.last().open();
    expect(socket.status()).toBe('open');
  });

  it('can start again after an eviction even when stop is called first', async () => {
    // given
    await startAndOpen();
    FakeWebSocket.last().close(4001);

    // when
    socket.stop();
    socket.start();
    await flush();

    // then
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('closes a socket that was still connecting at stop as soon as it opens', async () => {
    socket.start();
    await flush();
    const ws = FakeWebSocket.last();
    const close = jest.spyOn(ws, 'close');
    socket.stop();
    expect(close).not.toHaveBeenCalled();
    ws.open();
    expect(close).toHaveBeenCalledTimes(1);
    expect(socket.status()).toBe('idle');
    expect(socket.epoch()).toBe(0);
  });

  it('keeps retrying and calling other callbacks when a callback throws', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const second = jest.fn();
    socket.subscribe(() => {
      throw new Error('boom');
    });
    socket.onEvent(() => {
      throw new Error('boom');
    });
    socket.onEvent(second);
    await startAndOpen();
    FakeWebSocket.last().message({ type: 'dm.room.updated', data: { roomId: 1 } });
    expect(second).toHaveBeenCalledTimes(1);
    FakeWebSocket.last().close(1006);
    await advance(1000);
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(2);
    warn.mockRestore();
  });
});
