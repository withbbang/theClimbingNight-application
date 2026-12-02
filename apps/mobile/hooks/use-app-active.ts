import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * 앱이 앞에 떠 있는지. 백그라운드면 false라 조회 주기를 멈추는 데 쓴다.
 * 처음 값과 변경 이벤트 모두 'background'만 멈춤으로 본다. iOS는 첫 실행·권한 창·제어 센터에서 'inactive'를 거치는데,
 * 그 뒤 'active'로 돌아올 때 change 이벤트가 오지 않을 수 있어 'inactive'에서 멈추면 다시 켜지지 않는다.
 */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state !== 'background'),
    );
    return () => subscription.remove();
  }, []);
  return active;
}
