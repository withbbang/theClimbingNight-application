import type { ReactElement } from 'react';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';

import { AdminShell } from '@/components/admin/AdminShell';
import { ToastProvider } from '@/components/admin/Toast';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminFetch } from '@/lib/api';
import { fail, mockServer, ok } from '@/test-utils/server';

const replace = vi.fn();
let pathname = '/admin';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname,
}));

const admin = { id: 1, nickname: '크림프장인', role: 'ADMIN' };
const authRequired = fail(401, 'AUTH_REQUIRED', '로그인이 필요해요.');

function renderShell(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <MotionConfig skipAnimations>
        <ToastProvider>
          <AdminShell>{ui}</AdminShell>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>,
  );
  return { client, ...result };
}

function Probe({ path }: { path: string }) {
  useQuery({ queryKey: ['probe', path], queryFn: () => adminFetch(path) });
  return null;
}

function WriteButton() {
  const write = useAdminMutation(() => adminFetch('/x', { method: 'POST' }), []);
  return <button onClick={() => write.mutate()}>쓰기</button>;
}

beforeEach(() => {
  replace.mockClear();
  pathname = '/admin';
});

it('redirects to login with next when me is 401', async () => {
  mockServer({ '/users/me': authRequired });

  renderShell(<p>본문</p>);

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin'));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('본문')).not.toBeInTheDocument();
});

it('shows the blocked screen for a non-admin', async () => {
  mockServer({ '/users/me': ok({ id: 2, nickname: '슬랩요정', role: 'MEMBER' }) });

  renderShell(<p>본문</p>);

  expect(await screen.findByText('운영진만 볼 수 있어요')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument();
  expect(screen.queryByText('본문')).not.toBeInTheDocument();
});

it('shows the blocked screen when me is 403', async () => {
  mockServer({ '/users/me': fail(403, 'AUTH_FORBIDDEN', '권한이 없어요.') });

  renderShell(<p>본문</p>);

  expect(await screen.findByText('운영진만 볼 수 있어요')).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

it('shows the error and retries', async () => {
  let reply = fail(500, 'COMMON_INTERNAL', '잠시 후 다시 시도해 주세요.');
  mockServer({ '/users/me': () => reply });

  renderShell(<p>본문</p>);

  expect(await screen.findByText('잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  reply = ok(admin);
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(await screen.findByText('본문')).toBeInTheDocument();
});

it('renders the rail with my nickname for an admin', async () => {
  mockServer({ '/users/me': ok(admin) });

  renderShell(<p>본문</p>);

  expect(await screen.findByText('본문')).toBeInTheDocument();
  const rail = screen.getByRole('navigation', { name: '운영 메뉴' });
  expect(within(rail).getByRole('link', { name: '처리할 일' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByText('크림프장인')).toBeInTheDocument();
});

it('keeps vertical padding in the scrolling menu so the focus outline is not clipped', async () => {
  mockServer({ '/users/me': ok(admin) });

  renderShell(<p>본문</p>);

  await screen.findByText('본문');
  expect(screen.getByRole('navigation', { name: '운영 메뉴' })).toHaveClass(
    'overflow-y-auto',
    'py-1.5',
  );
});

it('hides the console and shows the notice on small screens', async () => {
  mockServer({ '/users/me': ok(admin) });

  renderShell(<p>본문</p>);

  await screen.findByText('본문');
  const notice = screen.getByText(/PC나 태블릿에서 열어 주세요/).closest('[data-small-screen]');
  const consoleRoot = screen.getByText('본문').closest('[data-console]');
  expect(notice).toHaveClass('md:hidden');
  expect(consoleRoot).toHaveClass('hidden', 'md:flex');
});

/** 처음 한 번은 운영진으로 답하고, 그다음부터는 세션이 끝난 것처럼 401을 준다. */
function meThenExpired() {
  let first = true;
  return () => {
    if (first) {
      first = false;
      return ok(admin);
    }
    return authRequired;
  };
}

const meCalls = (server: ReturnType<typeof mockServer>) =>
  server.paths.filter((path) => path === '/users/me').length;

it('keeps the screen when another query is 401 but the session is still valid', async () => {
  const server = mockServer({ '/users/me': ok(admin), '/a': authRequired });

  const { client } = renderShell(<Probe path="/a" />);

  await waitFor(() => expect(meCalls(server)).toBe(2));
  await waitFor(() => expect(client.getQueryState(['probe', '/a'])?.status).toBe('error'));
  await act(async () => {});
  expect(meCalls(server)).toBe(2);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByRole('navigation', { name: '운영 메뉴' })).toBeInTheDocument();
});

it('redirects with next when another query is 401 and the session check is 401 too', async () => {
  pathname = '/admin/members';
  const server = mockServer({ '/users/me': meThenExpired(), '/a': authRequired });

  renderShell(<Probe path="/a" />);

  await waitFor(() => expect(replace).toHaveBeenCalled());
  await waitFor(() => expect(meCalls(server)).toBeGreaterThanOrEqual(2));
  await act(async () => {});
  expect(replace).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin%2Fmembers');
});

it('checks the session once and redirects once when two queries are 401 together', async () => {
  pathname = '/admin/members';
  const server = mockServer({
    '/users/me': meThenExpired(),
    '/a': authRequired,
    '/b': authRequired,
  });

  const { client } = renderShell(
    <>
      <Probe path="/a" />
      <Probe path="/b" />
    </>,
  );

  client.setQueryData(['admin', 'members'], ['크림프장인']);
  await waitFor(() => expect(replace).toHaveBeenCalled());
  // 확인 요청이 나간 것을 본 뒤 한 번 더 흘려 보내고 센다.
  await waitFor(() => expect(meCalls(server)).toBeGreaterThanOrEqual(2));
  await act(async () => {});
  expect(replace).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin%2Fmembers');
  // 처음 받은 것 + 확인 한 번. 그 뒤 비운 캐시를 다시 받는 건 로그인 화면으로 가는 중이라 세지 않는다.
  expect(meCalls(server)).toBeLessThanOrEqual(3);
  // 화면에 붙은 쿼리는 비운 뒤 다시 받으니, 붙지 않은 목록이 사라졌는지로 본다.
  expect(client.getQueryData(['admin', 'members'])).toBeUndefined();
});

it('shares one session check when two queries are 401 while the session is valid', async () => {
  const server = mockServer({ '/users/me': ok(admin), '/a': authRequired, '/b': authRequired });

  const { client } = renderShell(
    <>
      <Probe path="/a" />
      <Probe path="/b" />
    </>,
  );

  await waitFor(() => expect(meCalls(server)).toBe(2));
  await waitFor(() => {
    expect(client.getQueryState(['probe', '/a'])?.status).toBe('error');
    expect(client.getQueryState(['probe', '/b'])?.status).toBe('error');
  });
  await act(async () => {});
  expect(meCalls(server)).toBe(2);
  expect(replace).not.toHaveBeenCalled();
});

it('rechecks the session when a mutation is 401', async () => {
  const server = mockServer({ '/users/me': meThenExpired(), 'POST /x': authRequired });

  const { client } = renderShell(<p>본문</p>);
  await screen.findByText('본문');
  void client
    .getMutationCache()
    .build(client, { mutationFn: () => adminFetch('/x', { method: 'POST' }) })
    .execute(undefined)
    .catch(() => undefined);

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin'));
  expect(meCalls(server)).toBeGreaterThanOrEqual(2);
  expect(replace).toHaveBeenCalledTimes(1);
});

it('keeps the session and shows the error when a write gets 401 but me is fine', async () => {
  const server = mockServer({ '/users/me': ok(admin), 'POST /x': authRequired });
  renderShell(<WriteButton />);

  await userEvent.click(await screen.findByRole('button', { name: '쓰기' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    '이 화면에서 쓸 수 없는 요청이에요. 페이지를 새로 고친 뒤 다시 해 주세요.',
  );
  // 쓰기가 401을 받은 뒤 세션을 다시 확인한 것까지 본 다음에 센다.
  await waitFor(() => expect(meCalls(server)).toBe(2));
  await act(async () => {});
  expect(replace).not.toHaveBeenCalled();
});

it('logs out and goes to login', async () => {
  const server = mockServer({
    '/users/me': ok(admin),
    'DELETE /web-sessions/current': { status: 204 },
  });
  const { client } = renderShell(<p>본문</p>);
  await screen.findByText('본문');
  client.setQueryData(['admin', 'members'], ['크림프장인']);

  await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/login'));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(
    server.calls.some((c) => c.method === 'DELETE' && c.path === '/web-sessions/current'),
  ).toBe(true);
  expect(client.getQueryData(['admin', 'members'])).toBeUndefined();
});

it('treats a 401 logout as logged out', async () => {
  mockServer({ '/users/me': ok(admin), 'DELETE /web-sessions/current': authRequired });
  renderShell(<p>본문</p>);
  await screen.findByText('본문');

  await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/login'));
  await act(async () => {});
  expect(replace).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows a toast when logout fails otherwise', async () => {
  mockServer({
    '/users/me': ok(admin),
    'DELETE /web-sessions/current': fail(500, 'COMMON_INTERNAL', '잠시 후 다시 시도해 주세요.'),
  });
  renderShell(<p>본문</p>);
  await screen.findByText('본문');

  await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('잠시 후 다시 시도해 주세요.');
  expect(replace).not.toHaveBeenCalled();
});

it('asks before logging out everywhere', async () => {
  const server = mockServer({ '/users/me': ok(admin), 'DELETE /web-sessions': { status: 204 } });
  renderShell(<p>본문</p>);
  await screen.findByText('본문');

  await userEvent.click(screen.getByRole('button', { name: '모든 기기에서 로그아웃' }));
  const dialog = await screen.findByRole('dialog');
  expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false);

  await userEvent.click(within(dialog).getByRole('button', { name: '모두 로그아웃' }));

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/login'));
  expect(server.calls.some((c) => c.method === 'DELETE' && c.path === '/web-sessions')).toBe(true);
});
