import { act, renderHook } from '@testing-library/react';

import { useDebouncedValue } from '@/hooks/use-debounced-value';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('returns the first value right away', () => {
  const { result } = renderHook(() => useDebouncedValue('크림프', 300));

  expect(result.current).toBe('크림프');
});

it('settles on the last value once it stays unchanged for the delay', () => {
  // given
  const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 300), {
    initialProps: { value: '' },
  });

  // when
  rerender({ value: '슬' });
  act(() => vi.advanceTimersByTime(200));
  rerender({ value: '슬랩' });
  act(() => vi.advanceTimersByTime(299));

  // then
  expect(result.current).toBe('');
  act(() => vi.advanceTimersByTime(1));
  expect(result.current).toBe('슬랩');
});

it('drops the pending value on unmount', () => {
  // given
  const { rerender, unmount } = renderHook(({ value }) => useDebouncedValue(value, 300), {
    initialProps: { value: '' },
  });
  rerender({ value: '볼더' });

  // when
  unmount();

  // then
  expect(vi.getTimerCount()).toBe(0);
});

it('waits 300ms by default', () => {
  // given
  const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), {
    initialProps: { value: '' },
  });

  // when
  rerender({ value: '슬랩' });
  act(() => vi.advanceTimersByTime(299));

  // then
  expect(result.current).toBe('');
  act(() => vi.advanceTimersByTime(1));
  expect(result.current).toBe('슬랩');
});
