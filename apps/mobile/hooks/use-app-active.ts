import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** 앱이 앞에 떠 있는지. 백그라운드·비활성이면 false라 조회 주기를 멈추는 데 쓴다. */
export function useAppActive() {
  // 처음 값도 변경 이벤트와 같은 기준('active')으로 본다. 값을 아직 모르면(null) 멈추지 않게 켜 둔다.
  const [active, setActive] = useState(
    AppState.currentState == null || AppState.currentState === 'active',
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  return active;
}
