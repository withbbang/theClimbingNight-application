import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { NativeScrollEvent } from 'react-native';

/** FlashList `maintainVisibleContentPosition.autoscrollToBottomThreshold`에 넘기는 값. 보이는 높이에 대한 비율. */
export const AUTOSCROLL_TO_BOTTOM_THRESHOLD = 0.2;
/** FlashList는 목록 아래 여백(contentContainerStyle padding)을 빼고 재므로 그만큼 너그럽게 본다. */
const SLACK = 24;
/** 펼친 뒤 이 시간 안에 오는 높이 변화만 펼침 때문으로 본다(측정이 두세 번에 나눠 올 수 있음). */
export const STICK_WINDOW_MS = 500;

interface Metrics {
  offset: number;
  visible: number;
  content: number;
}

function nearBottom({ offset, visible, content }: Metrics) {
  return content - (offset + visible) <= AUTOSCROLL_TO_BOTTOM_THRESHOLD * visible + SLACK;
}

/**
 * 맨 아래 가까이에서 줄을 펼치면(차단 메시지 보기) 펼친 높이만큼 늘어난 뒤 맨 아래로 붙인다.
 *
 * FlashList 2.3.2는 맨 아래 근처인지(`pendingAutoscrollToBottom`)를 스크롤과 렌더 완료 때 기억해 두고,
 * `data`가 바뀌거나 내용 높이가 바뀔 때 맨 아래로 스크롤한다. 그런데 높이 변화 쪽은 마지막 위치 확인에서
 * 100ms가 지나야 실행되고, 줄 높이가 바뀐 렌더의 완료 처리가 바로 그 확인을 다시 해서 늘 건너뛴다.
 * 그래서 펼친 순간에는 그대로 있다가 다음 `data` 변경(15초 상태 갱신 등) 때 아무 조작 없이 목록이 튄다.
 *
 * 높이는 위쪽 줄이 처음 측정될 때도 바뀌므로 모든 변화에 붙이면 위로 끌어올리는 중에 맨 아래로 당겨진다.
 * 그래서 화면이 `arm()`을 부른 직후(`STICK_WINDOW_MS` 안)의 변화에만, 펼칠 때 맨 아래 근처였고
 * 사용자가 끌거나 관성으로 스크롤하는 중이 아닐 때만 붙인다.
 */
export function useStickToBottom(scrollToEnd: () => void) {
  const metrics = useRef<Metrics | null>(null);
  const armedUntil = useRef(0);
  const touching = useRef(false);
  const latest = useRef(scrollToEnd);
  useEffect(() => {
    latest.current = scrollToEnd;
  });

  const arm = useCallback(() => {
    const now = metrics.current;
    armedUntil.current =
      now && !touching.current && nearBottom(now) ? Date.now() + STICK_WINDOW_MS : 0;
  }, []);

  const onScroll = useCallback((event: NativeScrollEvent) => {
    metrics.current = {
      offset: event.contentOffset.y,
      visible: event.layoutMeasurement.height,
      content: event.contentSize.height,
    };
  }, []);

  const onContentSizeChange = useCallback((_width: number, height: number) => {
    if (metrics.current) {
      metrics.current = { ...metrics.current, content: height };
    }
    if (touching.current || Date.now() > armedUntil.current) {
      return;
    }
    latest.current();
  }, []);

  return useMemo(() => {
    const start = () => {
      touching.current = true;
      armedUntil.current = 0;
    };
    const end = () => {
      touching.current = false;
    };
    return {
      arm,
      onScroll,
      onContentSizeChange,
      onScrollBeginDrag: start,
      onMomentumScrollBegin: start,
      onScrollEndDrag: end,
      onMomentumScrollEnd: end,
    };
  }, [arm, onContentSizeChange, onScroll]);
}
