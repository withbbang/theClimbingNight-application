/**
 * 영상 압축·올리기처럼 오래 걸리는 일을 하는 동안 화면을 켜 두고,
 * iOS에서는 앱을 잠깐 떠나도 시스템이 주는 짧은 유예 시간만큼 이어 가게 한다.
 *
 * 앱을 오래 떠나면 iOS가 멈추게 한다. 그때는 실패로 끝나고, 화면이 "중단됐어요"를 보인다.
 */
import { Platform } from 'react-native';

import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

import { Video } from 'react-native-compressor';

/** 시작한 것을 되돌리는 함수를 돌려준다. 실패해도 일 자체는 막지 않는다. */
export function keepWorking(tag: string, { background }: { background: boolean }): () => void {
  const awake = activateKeepAwakeAsync(tag).then(
    () => true,
    () => false,
  );
  // 네이티브는 한 번에 하나만 받는다. 시작하지 못했으면 끝내지도 않는다.
  const task =
    background && Platform.OS === 'ios'
      ? Video.activateBackgroundTask().then(
          () => true,
          () => false,
        )
      : Promise.resolve(false);
  return () => {
    void awake.then((on) => (on ? deactivateKeepAwake(tag) : undefined)).catch(() => {});
    // 유예 시간이 이미 끝났으면 거절된다.
    void task.then((on) => (on ? Video.deactivateBackgroundTask() : undefined)).catch(() => {});
  };
}
