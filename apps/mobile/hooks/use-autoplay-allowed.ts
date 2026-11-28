import { useReducedMotion } from 'react-native-reanimated';

import { NetworkStateType, useNetworkState } from 'expo-network';

import { useAutoplayPref } from '@/hooks/use-autoplay-pref';

/**
 * 동작 줄이기면 false, 셀룰러인데 설정이 꺼져 있으면 false, 그 밖(연결 종류 UNKNOWN 포함)은 true.
 * 저장된 설정을 읽기 전, 연결 종류를 아직 모를 때(type 없음)도 false다. 끈 사람에게 셀룰러에서 잠깐 재생되지 않게 한다.
 */
export function useAutoplayAllowed(): boolean {
  const reduced = useReducedMotion();
  const { type } = useNetworkState();
  const { autoplayOnCellular, loaded } = useAutoplayPref();
  if (reduced || !loaded || type === undefined) {
    return false;
  }
  return !(type === NetworkStateType.CELLULAR && !autoplayOnCellular);
}
