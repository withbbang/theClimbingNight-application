import { useEffect, useState } from 'react';

/** 검색어 입력이 멈춘 뒤 요청을 보내기까지 기다리는 시간. */
export const SEARCH_DELAY_MS = 300;

/** 값이 delayMs 동안 바뀌지 않으면 그 값을 돌려준다. 그 전에는 마지막으로 굳은 값을 돌려준다. */
export function useDebouncedValue<T>(value: T, delayMs: number = SEARCH_DELAY_MS): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
