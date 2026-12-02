import { adminFetch, apiFetch } from '@/lib/api';
import { ApiError, isAuthRequired, isForbidden, isNotFound } from '@/lib/api-error';
import { fail, mockServer, ok } from '@/test-utils/server';

afterEach(() => {
  vi.useRealTimers();
});

it('calls the same origin', async () => {
  mockServer({ '/notices/1': ok({ id: 1 }) });

  expect(await apiFetch('/notices/1')).toEqual({ id: 1 });
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/v1/notices/1');
});

it('throws ApiError with the server message', async () => {
  mockServer({ '/notices/1': fail(404, 'COMMON_NOT_FOUND', '요청한 항목을 찾을 수 없습니다.') });

  const error = await apiFetch('/notices/1').catch((e: unknown) => e);

  expect(error).toMatchObject({
    code: 'COMMON_NOT_FOUND',
    message: '요청한 항목을 찾을 수 없습니다.',
  });
  expect(isNotFound(error)).toBe(true);
});

it.each([502, 200])('reports an unreadable %i as CLIENT_BAD_RESPONSE', async (status) => {
  globalThis.fetch = vi.fn(async () => new Response('<html>', { status }));

  await expect(apiFetch('/x')).rejects.toMatchObject({ code: 'CLIENT_BAD_RESPONSE', status });
});

it('reports a lost connection', async () => {
  mockServer({});

  await expect(apiFetch('/x')).rejects.toMatchObject({ code: 'CLIENT_NETWORK' });
});

it('reports a timeout after 15 seconds', async () => {
  vi.useFakeTimers();
  globalThis.fetch = vi.fn(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
      }),
  );
  const settled = vi.fn();
  const result = apiFetch('/x').catch((e: unknown) => {
    settled();
    return e;
  });

  await vi.advanceTimersByTimeAsync(14_999);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toMatchObject({ code: 'CLIENT_TIMEOUT' });
});

describe('adminFetch', () => {
  it('sends X-Admin-Web and JSON body', async () => {
    mockServer({ 'POST /web-sessions': { status: 201, body: { success: true, data: { id: 1 } } } });

    const result = await adminFetch('/web-sessions', {
      method: 'POST',
      body: { code: 'K7Q2MX4P' },
    });

    expect(result).toEqual({ id: 1 });
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('/api/v1/web-sessions');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      Accept: 'application/json',
      'X-Admin-Web': '1',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init?.body as string)).toEqual({ code: 'K7Q2MX4P' });
  });

  it('returns undefined for 204', async () => {
    mockServer({ 'DELETE /web-sessions/current': { status: 204 } });

    await expect(
      adminFetch('/web-sessions/current', { method: 'DELETE' }),
    ).resolves.toBeUndefined();
  });

  it('sends FormData without Content-Type', async () => {
    mockServer({ 'POST /media': ok({ id: 2 }) });
    const form = new FormData();
    form.append('file', 'x');

    await adminFetch('/media', { method: 'POST', form });

    const init = vi.mocked(fetch).mock.calls[0][1];
    expect(init?.body).toBe(form);
    expect(init?.headers).not.toHaveProperty('Content-Type');
    expect(init?.headers).toMatchObject({ 'X-Admin-Web': '1' });
  });

  it('throws ApiError with server message', async () => {
    mockServer({ '/users/me': fail(401, 'AUTH_REQUIRED', '로그인이 필요합니다.') });

    const error = await adminFetch('/users/me').catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: 'AUTH_REQUIRED',
      message: '로그인이 필요합니다.',
      status: 401,
    });
    expect(isAuthRequired(error)).toBe(true);
    expect(isForbidden(error)).toBe(false);
  });

  it('isForbidden matches 403 AUTH_FORBIDDEN only', () => {
    expect(isForbidden(new ApiError('AUTH_FORBIDDEN', '', 403))).toBe(true);
    expect(isForbidden(new ApiError('AUTH_FORBIDDEN', '', 401))).toBe(false);
    expect(isForbidden(new Error('x'))).toBe(false);
  });

  it('reports a lost connection', async () => {
    mockServer({});

    await expect(adminFetch('/x')).rejects.toMatchObject({ code: 'CLIENT_NETWORK' });
  });
});

it('apiFetch does not send X-Admin-Web', async () => {
  mockServer({ '/notices/1': ok({ id: 1 }) });

  await apiFetch('/notices/1');

  expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toEqual({ Accept: 'application/json' });
});
