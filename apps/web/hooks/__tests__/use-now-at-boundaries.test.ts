import { act, renderHook } from '@testing-library/react';

import { useNowAtBoundaries } from '@/hooks/use-now-at-boundaries';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const at = (iso: string) => Date.parse(iso);

it('re-renders when the next boundary passes, then waits for the one after', () => {
  // given
  const start = at('2026-12-01T00:01:00Z');
  const end = at('2026-12-01T00:02:00Z');
  let renders = 0;
  const { result } = renderHook(() => {
    renders += 1;
    return useNowAtBoundaries([start, end]);
  });
  const first = renders;
  expect(result.current).toBeLessThan(start);

  // when: 시작 시각
  act(() => void vi.advanceTimersByTime(60_000));

  // then
  expect(result.current).toBeGreaterThanOrEqual(start);
  expect(result.current).toBeLessThan(end);
  expect(renders).toBeGreaterThan(first);

  // when: 종료 시각
  act(() => void vi.advanceTimersByTime(60_000));

  // then
  expect(result.current).toBeGreaterThanOrEqual(end);
});

it('sets no timer when every boundary has passed', () => {
  // given
  const spy = vi.spyOn(globalThis, 'setTimeout');

  // when
  renderHook(() => useNowAtBoundaries([at('2026-11-30T00:00:00Z')]));

  // then
  expect(spy).not.toHaveBeenCalled();
});
