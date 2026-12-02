import { AppState, type AppStateStatus } from 'react-native';

import { act, renderHook } from '@testing-library/react-native';

import { useAppActive } from '@/hooks/use-app-active';

function setCurrent(state: AppStateStatus | null) {
  jest.replaceProperty(AppState, 'currentState', state as AppStateStatus);
}

it.each([
  ['active', true],
  ['inactive', true],
  ['background', false],
] as const)('starts as %s -> %s, the same as the change event', async (state, expected) => {
  setCurrent(state);
  const { result } = await renderHook(() => useAppActive());
  expect(result.current).toBe(expected);
});

it('treats an unknown first state as active so polling does not stall', async () => {
  setCurrent(null);
  const { result } = await renderHook(() => useAppActive());
  expect(result.current).toBe(true);
});

it('follows change events', async () => {
  setCurrent('active');
  let handler: (state: AppStateStatus) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    handler = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() };
  });
  const { result } = await renderHook(() => useAppActive());

  await act(async () => handler('background'));
  expect(result.current).toBe(false);
  await act(async () => handler('inactive'));
  expect(result.current).toBe(true);
  await act(async () => handler('background'));
  await act(async () => handler('active'));
  expect(result.current).toBe(true);
});
