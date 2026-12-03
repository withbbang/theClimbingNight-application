import { act, fireEvent, screen } from 'expo-router/testing-library';

import { fail, flush, mockServer, ok, renderApp } from '@/test-utils/app';
import { press } from '@/test-utils/screen';
import { startAs } from '@/test-utils/session';

jest.mock('expo-secure-store', () =>
  jest.requireActual('@/test-utils/native-mocks').secureStoreMock(),
);
jest.mock('expo-splash-screen', () => jest.requireActual('@/test-utils/native-mocks').splashMock());
jest.mock('expo-haptics', () => jest.requireActual('@/test-utils/native-mocks').hapticsMock());
jest.mock('@/lib/social', () => jest.requireActual('@/test-utils/native-mocks').socialMock());

/** 그려진 적이 있는 남은 시간 문구. 다시 그려지기 전의 한 프레임도 놓치지 않는다. */
const rendered: string[] = [];
jest.mock('@/components/ui/AppText', () => {
  const actual = jest.requireActual('@/components/ui/AppText');
  return {
    ...actual,
    // AppText를 일반 함수로 호출하므로 AppText가 forwardRef/memo가 되면 깨진다.
    AppText: (props: { children?: unknown }) => {
      if (typeof props.children === 'string' && props.children.endsWith('초 남았어요')) {
        rendered.push(props.children);
      }
      return actual.AppText(props);
    },
  };
});

const CODES = 'POST /web-login-codes';
const issued = () => ok({
    code: 'K7Q2MX4P',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    expiresInSeconds: 60,
  });

/** 1초씩 나눠 흘린다. 한 번에 건너뛰면 다시 그려지기 전이라 다음 타이머가 잡히지 않는다. */
async function tick(ms: number) {
  for (let left = ms; left > 0; left -= 1000) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(Math.min(1000, left));
    });
  }
}

beforeEach(() => {
  rendered.length = 0;
  return startAs('ADMIN');
});

it('shows the code with a dash and the address', async () => {
  mockServer({ [CODES]: issued });
  await renderApp('/admin/web-login');
  expect(screen.getByText('K7Q2-MX4P')).toBeOnTheScreen();
  expect(screen.getByText('PC에서 관리자 웹 주소를 열고 이 코드를 넣으세요.')).toBeOnTheScreen();
  expect(screen.getByText('https://api.test/admin')).toBeOnTheScreen();
});

it('counts down every second', async () => {
  mockServer({ [CODES]: issued });
  await renderApp('/admin/web-login');
  expect(screen.getByText('60초 남았어요')).toBeOnTheScreen();
  await tick(1000);
  expect(screen.getByText('59초 남았어요')).toBeOnTheScreen();
});

it('never shows more than 60 seconds even when the response is slow', async () => {
  mockServer({
    [CODES]: () => {
      jest.setSystemTime(Date.now() + 2000);
      return issued();
    },
  });
  await renderApp('/admin/web-login');
  expect(screen.getByText('60초 남았어요')).toBeOnTheScreen();
  expect(rendered.length).toBeGreaterThan(0);
  expect(rendered.every((text) => Number.parseInt(text, 10) <= 60)).toBe(true);
});

it('hides the code after it expires and asks again only on press', async () => {
  const server = mockServer({ [CODES]: issued });
  await renderApp('/admin/web-login');
  await tick(60_000);
  expect(screen.queryByText('K7Q2-MX4P')).toBeNull();
  expect(screen.getByText('시간이 지났어요')).toBeOnTheScreen();
  await tick(5000);
  expect(server.count(CODES)).toBe(1);
  await press('새 코드 받기');
  expect(server.count(CODES)).toBe(2);
  expect(screen.getByText('K7Q2-MX4P')).toBeOnTheScreen();
});

it('shows the error message when the request fails', async () => {
  mockServer({ [CODES]: fail(403, 'AUTH_FORBIDDEN', '권한이 없어요.') });
  await renderApp('/admin/web-login');
  await flush();
  expect(screen.getByText('권한이 없어요.')).toBeOnTheScreen();
});

it('counts from the arrival time even when the device clock is ahead of the server', async () => {
  mockServer({
    [CODES]: () =>
      ok({
        code: 'K7Q2MX4P',
        expiresAt: new Date(Date.now() - 120_000).toISOString(),
        expiresInSeconds: 60,
      }),
  });
  await renderApp('/admin/web-login');
  expect(screen.getByText('K7Q2-MX4P')).toBeOnTheScreen();
  expect(screen.getByText('60초 남았어요')).toBeOnTheScreen();
});

it('shows the button loading while a code is requested, first and again', async () => {
  let release: () => void = () => {};
  let first = true;
  mockServer({
    [CODES]: async () => {
      if (!first) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      first = false;
      return issued();
    },
  });
  await renderApp('/admin/web-login');
  await tick(60_000);
  await fireEvent.press(screen.getByRole('button', { name: '새 코드 받기' }));
  await flush();
  expect(screen.getByRole('button', { name: '새 코드 받기' })).toBeBusy();
  await act(async () => release());
  await flush();
  expect(screen.getByText('K7Q2-MX4P')).toBeOnTheScreen();
});

it('counts down from expiresInSeconds in the response', async () => {
  mockServer({
    [CODES]: () =>
      ok({
        code: 'K7Q2MX4P',
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
        expiresInSeconds: 30,
      }),
  });
  await renderApp('/admin/web-login');
  expect(screen.getByText('30초 남았어요')).toBeOnTheScreen();
  await tick(30_000);
  expect(screen.getByText('시간이 지났어요')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: '새 코드 받기' })).toBeOnTheScreen();
});

it('falls back to 60 seconds when the response has no lifetime', async () => {
  mockServer({ [CODES]: () => ok({ code: 'K7Q2MX4P', expiresAt: new Date().toISOString() }) });
  await renderApp('/admin/web-login');
  expect(screen.getByText('60초 남았어요')).toBeOnTheScreen();
});
