import { useEffect, useSyncExternalStore } from 'react';

import * as SecureStore from 'expo-secure-store';

export const AUTOPLAY_PREF_KEY = 'pref.autoplayOnCellular';

export function createAutoplayPrefStore() {
  let value = true;
  let loaded = false;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function set(next: boolean) {
    value = next;
    listeners.forEach((listener) => listener());
  }

  return {
    get: () => value,
    /** 테스트에서 처음 상태로 돌린다. */
    reset() {
      value = true;
      loaded = false;
      loading = null;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 저장된 값을 한 번만 읽는다. 읽지 못하면 기본값(켬)을 쓴다. */
    load() {
      loading ??= SecureStore.getItemAsync(AUTOPLAY_PREF_KEY)
        .then((stored) => {
          // 읽는 사이 사용자가 바꿨으면 그 값을 지킨다.
          if (!loaded && stored !== null) {
            set(stored !== 'false');
          }
        })
        .catch(() => {})
        .finally(() => {
          loaded = true;
        });
      return loading;
    },
    /** 먼저 화면 값을 바꾸고, 저장에 실패하면 이전 값으로 되돌린 뒤 reject한다. */
    async save(next: boolean) {
      const previous = value;
      loaded = true;
      set(next);
      try {
        await SecureStore.setItemAsync(AUTOPLAY_PREF_KEY, String(next));
      } catch (error) {
        set(previous);
        throw error;
      }
    },
  };
}

export const autoplayPrefStore = createAutoplayPrefStore();

export function useAutoplayPref(): {
  autoplayOnCellular: boolean;
  setAutoplayOnCellular: (v: boolean) => Promise<void>;
} {
  const autoplayOnCellular = useSyncExternalStore(autoplayPrefStore.subscribe, autoplayPrefStore.get);
  useEffect(() => {
    void autoplayPrefStore.load();
  }, []);
  return { autoplayOnCellular, setAutoplayOnCellular: autoplayPrefStore.save };
}
