import type { ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';

export interface Reply {
  status: number;
  body?: unknown;
}

export const ok = (data: unknown): Reply => ({ status: 200, body: { success: true, data } });

export const fail = (status: number, code: string, message: string): Reply => ({
  status,
  body: { success: false, error: { code, message } },
});

export interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * 경로별 응답을 정한다. 키가 'POST /web-sessions'처럼 메서드로 시작하면 그 메서드만, 경로만이면 GET이다.
 * 없는 경로는 네트워크 오류다.
 */
export function mockServer(routes: Record<string, Reply | (() => Reply)>) {
  const calls: Call[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const rawBody = init?.body;
    calls.push({
      method,
      path,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody,
    });
    const route =
      method === 'GET' ? (routes[`GET ${path}`] ?? routes[path]) : routes[`${method} ${path}`];
    if (!route) {
      throw new TypeError('Failed to fetch');
    }
    const reply = typeof route === 'function' ? route() : route;
    return new Response(reply.body ? JSON.stringify(reply.body) : null, { status: reply.status });
  });
  return {
    calls,
    get paths() {
      return calls.map((c) => c.path);
    },
  };
}

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}
