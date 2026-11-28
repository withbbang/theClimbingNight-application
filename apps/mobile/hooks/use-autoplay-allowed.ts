import { useReducedMotion } from 'react-native-reanimated';

import { NetworkStateType, useNetworkState } from 'expo-network';

import { useAutoplayPref } from '@/hooks/use-autoplay-pref';

/** 동작 줄이기면 false, 셀룰러인데 설정이 꺼져 있으면 false, 그 밖(알 수 없음 포함)은 true. */
export function useAutoplayAllowed(): boolean {
  const reduced = useReducedMotion();
  const { type } = useNetworkState();
  const { autoplayOnCellular } = useAutoplayPref();
  if (reduced) {
    return false;
  }
  return !(type === NetworkStateType.CELLULAR && !autoplayOnCellular);
}
