import { Keyboard, Platform, Text, type EmitterSubscription } from 'react-native';

import { act, render, screen } from '@testing-library/react-native';

import { Screen } from '@/components/ui/Screen';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 30, left: 0, right: 0 }),
}));

// KeyboardAvoidingView도 같은 이벤트를 들으므로 이름마다 모두 모아 둔다.
let listeners: Map<string, (() => void)[]>;

const emit = (name: string) =>
  act(() => {
    for (const listener of listeners.get(name) ?? []) {
      listener();
    }
  });

beforeEach(() => {
  listeners = new Map();
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    listeners.set(name, [...(listeners.get(name) ?? []), listener as () => void]);
    return { remove: jest.fn() } as unknown as EmitterSubscription;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** 안쪽 View의 아래 여백. 위 inset은 0, space(4)=16이라 paddingTop은 16이다. */
function paddingBottom() {
  const match = /"paddingTop":16,"paddingBottom":(\d+)/.exec(JSON.stringify(screen.toJSON()));
  return match ? Number(match[1]) : null;
}

it('lets the scroll view bring the focused field above the keyboard on iOS', async () => {
  await render(
    <Screen scroll>
      <Text>내용</Text>
    </Screen>,
  );
  expect(JSON.stringify(screen.toJSON())).toContain('"automaticallyAdjustKeyboardInsets":true');
});

it('drops the safe-area bottom inset on Android while the keyboard covers it', async () => {
  // given: 아래 inset 30 + space(5) 20
  jest.replaceProperty(Platform, 'OS', 'android');
  await render(
    <Screen>
      <Text>내용</Text>
    </Screen>,
  );
  expect(paddingBottom()).toBe(50);

  // when
  await emit('keyboardDidShow');

  // then: 키보드가 내비게이션 바를 덮으므로 화면 여백만 남는다
  expect(paddingBottom()).toBe(20);

  // when
  await emit('keyboardDidHide');

  // then
  expect(paddingBottom()).toBe(50);
});

it('starts without the inset when the keyboard is already up on Android', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);

  // when
  await render(
    <Screen scroll>
      <Text>내용</Text>
    </Screen>,
  );

  // then
  expect(paddingBottom()).toBe(20);
});

it('keeps the safe-area bottom inset on iOS', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'ios');
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  await render(
    <Screen>
      <Text>내용</Text>
    </Screen>,
  );

  // when
  await emit('keyboardDidShow');

  // then
  expect(paddingBottom()).toBe(50);
});

it('leaves tab screens without a bottom inset unchanged on Android', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'android');
  await render(
    <Screen bottomInset={false}>
      <Text>내용</Text>
    </Screen>,
  );
  expect(paddingBottom()).toBe(0);

  // when
  await emit('keyboardDidShow');

  // then
  expect(paddingBottom()).toBe(0);
});
