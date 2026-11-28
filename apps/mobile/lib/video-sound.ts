// 영상 소리 상태. 앱을 켜 둔 동안 기억한다(저장하지 않음). 피드·상세가 같이 쓴다.
let muted = true;
/** 사용자가 소리 버튼을 한 번이라도 눌렀다. */
let chosen = false;
const listeners = new Set<() => void>();

export const videoSound = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** 피드는 처음에 소리를 끈다. */
  feedMuted: () => muted,
  /** 상세는 소리를 켜고 시작한다. 앱에서 소리 끔을 고른 적이 있으면 그 상태를 따른다. */
  detailMuted: () => chosen && muted,
  set(next: boolean) {
    chosen = true;
    muted = next;
    listeners.forEach((listener) => listener());
  },
  /** 테스트에서 처음 상태로 돌린다. */
  reset() {
    muted = true;
    chosen = false;
  },
};
