type Handler<E> = ((event: E) => void) | null;

/** 테스트용 WebSocket. `typeof WebSocket`로 단언해서 `WebSocketImpl`에 넘긴다. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];

  static reset() {
    FakeWebSocket.instances = [];
  }

  static last(): FakeWebSocket {
    return FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  }

  readonly url: string;
  readonly sent: string[] = [];
  readyState = 0;
  onopen: Handler<unknown> = null;
  onmessage: Handler<{ data: string }> = null;
  onclose: Handler<{ code: number }> = null;
  onerror: Handler<unknown> = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  /** 서버가 연결을 받아들인 것처럼 연다. */
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  /** 서버가 글 프레임을 보낸 것처럼 한다. 문자열이 아니면 JSON으로 만든다. */
  message(json: unknown) {
    this.onmessage?.({ data: typeof json === 'string' ? json : JSON.stringify(json) });
  }

  /** 앱이 닫을 때도, 서버가 닫을 때도 쓴다. */
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

export const FakeWebSocketImpl = FakeWebSocket as unknown as typeof WebSocket;
