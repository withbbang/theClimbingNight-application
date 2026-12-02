import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LoginForm } from '@/components/admin/LoginForm';
import { fail, mockServer, ok, renderWithQuery } from '@/test-utils/server';

const replace = vi.fn();
let next: string | null = '/admin/members';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(next ? { next } : {}),
}));

beforeEach(() => {
  replace.mockClear();
  next = '/admin/members';
});

it('sends the normalized code and goes to next', async () => {
  // given
  const server = mockServer({
    'POST /web-sessions': {
      status: 201,
      body: { success: true, data: { id: 1, nickname: '관리', role: 'ADMIN' } },
    },
  });
  const { client } = renderWithQuery(<LoginForm />);

  // when
  await userEvent.type(screen.getByLabelText('로그인 코드'), 'k7q2-mx4p ');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));

  // then
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/members'));
  expect(server.calls[0]).toMatchObject({
    method: 'POST',
    path: '/web-sessions',
    body: { code: 'K7Q2MX4P' },
  });
  expect(server.calls[0].headers['X-Admin-Web']).toBe('1');
  expect(client.getQueryData(['admin', 'me'])).toEqual({ id: 1, nickname: '관리', role: 'ADMIN' });
});

it('goes to /admin when next is unsafe', async () => {
  next = '//evil.com';
  mockServer({ 'POST /web-sessions': ok({ id: 1, nickname: '관리', role: 'ADMIN' }) });
  renderWithQuery(<LoginForm />);

  await userEvent.type(screen.getByLabelText('로그인 코드'), 'K7Q2MX4P');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));

  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin'));
});

it('shows the server message on a wrong code', async () => {
  // given
  const message = '코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요.';
  mockServer({ 'POST /web-sessions': fail(400, 'AUTH_WEB_CODE_INVALID', message) });
  renderWithQuery(<LoginForm />);

  // when
  await userEvent.type(screen.getByLabelText('로그인 코드'), 'K7Q2-MX4P');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));

  // then
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('로그인 코드')).toHaveValue('K7Q2-MX4P');
  expect(replace).not.toHaveBeenCalled();
});

it('shows the rate limit message', async () => {
  const message = '코드를 너무 여러 번 입력했어요. 1분 뒤 다시 해 주세요.';
  mockServer({ 'POST /web-sessions': fail(429, 'AUTH_WEB_CODE_RATE_LIMITED', message) });
  renderWithQuery(<LoginForm />);

  await userEvent.type(screen.getByLabelText('로그인 코드'), 'K7Q2MX4P');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
});

it('disables the button until 8 characters are entered', async () => {
  renderWithQuery(<LoginForm />);
  const button = screen.getByRole('button', { name: '로그인' });
  expect(button).toBeDisabled();

  await userEvent.type(screen.getByLabelText('로그인 코드'), 'k7q2-mx4');
  expect(button).toBeDisabled();

  await userEvent.type(screen.getByLabelText('로그인 코드'), 'p');
  expect(button).toBeEnabled();
});

it('explains where to get a code', () => {
  renderWithQuery(<LoginForm />);
  expect(screen.getByText(/앱 › 내 정보 › 운영진 메뉴 › 웹 로그인/)).toBeInTheDocument();
});

it('clears the error once the code is edited', async () => {
  const message = '코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요.';
  mockServer({ 'POST /web-sessions': fail(400, 'AUTH_WEB_CODE_INVALID', message) });
  renderWithQuery(<LoginForm />);
  const field = screen.getByLabelText('로그인 코드');
  await userEvent.type(field, 'K7Q2MX4P');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(field).toHaveAttribute('aria-invalid', 'true');

  await userEvent.type(field, '{Backspace}');

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(field).toHaveAttribute('aria-invalid', 'false');
  expect(field).not.toHaveAttribute('aria-describedby');
});

it('accepts a pasted code with surrounding spaces', async () => {
  // given
  const server = mockServer({
    'POST /web-sessions': ok({ id: 1, nickname: '관리', role: 'ADMIN' }),
  });
  const user = userEvent.setup();
  renderWithQuery(<LoginForm />);
  await user.click(screen.getByLabelText('로그인 코드'));

  // when
  await user.paste(' K7Q2-MX4P ');

  // then
  expect(screen.getByLabelText('로그인 코드')).toHaveValue(' K7Q2-MX4P ');
  const button = screen.getByRole('button', { name: '로그인' });
  expect(button).toBeEnabled();
  await user.click(button);
  await waitFor(() => expect(server.calls).toHaveLength(1));
  expect(server.calls[0].body).toEqual({ code: 'K7Q2MX4P' });
});
