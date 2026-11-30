import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** 앱이 앞에 떠 있는지. 백그라운드·비활성이면 false라 조회 주기를 멈추는 데 쓴다. */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  return active;
}
