import { Keyboard, Platform, type KeyboardEvent } from 'react-native';

import { renderHook } from '@testing-library/react-native';

import {
  ANDROID_SETTLE_MS,
  KEYBOARD_SETTLE_MARGIN_MS,
  useAfterKeyboardShow,
} from '@/hooks/use-after-keyboard-show';

let listeners: Map<string, (event: KeyboardEvent) => void>;
let remove: jest.Mock;

const show = (name: string, duration: number) =>
  listeners.get(name)?.({ duration } as KeyboardEvent);

beforeEach(() => {
  jest.useFakeTimers();
  listeners = new Map();
  remove = jest.fn();
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    listeners.set(name, listener as (event: KeyboardEvent) => void);
    return { remove } as never;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('runs on iOS only after the keyboard animation and the layout catch-up', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'ios');
  const run = jest.fn();
  await renderHook(() => useAfterKeyboardShow(() => true, run));

  // when
  show('keyboardWillShow', 250);
  jest.advanceTimersByTime(250 + KEYBOARD_SETTLE_MARGIN_MS - 1);

  // then
  expect(run).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
});

it('runs on Android only after the layout has had a moment to shrink', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'android');
  const run = jest.fn();
  await renderHook(() => useAfterKeyboardShow(() => true, run));

  // when
  show('keyboardDidShow', 0);
  jest.advanceTimersByTime(ANDROID_SETTLE_MS - 1);

  // then
  expect(listeners.has('keyboardWillShow')).toBe(false);
  expect(run).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
});

it('asks the condition when the keyboard event arrives, not after the wait', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'ios');
  let near = true;
  const run = jest.fn();
  await renderHook(() => useAfterKeyboardShow(() => near, run));

  // when: 목록이 줄어든 뒤에는 맨 아래에서 멀어진 것으로 보여도
  show('keyboardWillShow', 250);
  near = false;
  jest.advanceTimersByTime(1000);

  // then
  expect(run).toHaveBeenCalledTimes(1);

  // when: 이벤트 때 조건이 아니면
  show('keyboardWillShow', 250);
  jest.advanceTimersByTime(1000);

  // then
  expect(run).toHaveBeenCalledTimes(1);
});

it('cancels the pending run on unmount', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'ios');
  const run = jest.fn();
  const { unmount } = await renderHook(() => useAfterKeyboardShow(() => true, run));
  show('keyboardWillShow', 250);

  // when
  await unmount();
  jest.advanceTimersByTime(1000);

  // then
  expect(remove).toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it('keeps the earlier pending run when a later event no longer meets the condition', async () => {
  // given
  jest.replaceProperty(Platform, 'OS', 'ios');
  let near = true;
  const run = jest.fn();
  await renderHook(() => useAfterKeyboardShow(() => near, run));
  show('keyboardWillShow', 250);

  // when: 줄어드는 도중 다시 이벤트(QuickType 막대 등)가 왔고, 스크롤 위치가 바뀌어 조건이 거짓이면
  near = false;
  jest.advanceTimersByTime(100);
  show('keyboardWillShow', 250);
  jest.advanceTimersByTime(1000);

  // then: 첫 이벤트가 잡은 스크롤은 그대로 한 번 부른다
  expect(run).toHaveBeenCalledTimes(1);
});
