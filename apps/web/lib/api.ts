import { ApiError, badResponseError, networkError, timeoutError } from '@/lib/api-error';

const TIMEOUT_MS = 15_000;

type Envelope =
  | { success: true; data: unknown }
  | {
      success: false;
      error: { code: string; message: string; fields?: { field: string; reason: string }[] };
    };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface AdminFetchOptions {
  method?: Method;
  body?: unknown;
  form?: FormData;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let status: number;
  let text: string;
  try {
    const response = await fetch(`/api/v1${path}`, { ...init, signal: controller.signal });
    status = response.status;
    text = await response.text();
  } catch {
    throw controller.signal.aborted ? timeoutError() : networkError();
  } finally {
    clearTimeout(timer);
  }
  if (status === 204) {
    return undefined as T;
  }
  let envelope: Envelope | null;
  try {
    envelope = JSON.parse(text) as Envelope | null;
  } catch {
    throw badResponseError(status);
  }
  if (envelope?.success === true) {
    return envelope.data as T;
  }
  if (envelope?.success === false && envelope.error) {
    throw new ApiError(
      envelope.error.code,
      envelope.error.message,
      status,
      envelope.error.fields ?? [],
    );
  }
  throw badResponseError(status);
}

/** 로그인 없는 조회만 한다. 같은 주소의 /api로 보낸다. */
export function apiFetch<T>(path: string): Promise<T> {
  return request<T>(path, { headers: { Accept: 'application/json' } });
}

/** 관리자 화면용. 쿠키 세션과 함께 X-Admin-Web 헤더를 보낸다. 204는 undefined. */
export function adminFetch<T>(path: string, options: AdminFetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Admin-Web': '1' };
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  return request<T>(path, { method: options.method ?? 'GET', headers, body });
}
