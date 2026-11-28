import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * 앱이 백그라운드로 갔었는지 기억한다. 오래 걸리는 일을 시작할 때 `false`로 돌려놓고,
 * 그 일이 실패했을 때 `true`면 앱을 떠나서 멈춘 것으로 본다.
 */
export function useBackgrounded() {
  const went = useRef(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        went.current = true;
      }
    });
    return () => subscription.remove();
  }, []);
  return went;
}
