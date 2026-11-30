import { useCallback, useEffect, useRef } from 'react';
import type { NativeScrollEvent } from 'react-native';

/** FlashList `maintainVisibleContentPosition.autoscrollToBottomThreshold`에 넘기는 값. 보이는 높이에 대한 비율. */
export const AUTOSCROLL_TO_BOTTOM_THRESHOLD = 0.2;
/** FlashList는 목록 아래 여백(contentContainerStyle padding)을 빼고 재므로 그만큼 너그럽게 본다. */
const SLACK = 24;

interface Metrics {
  offset: number;
  visible: number;
  content: number;
}

function nearBottom({ offset, visible, content }: Metrics) {
  return content - (offset + visible) <= AUTOSCROLL_TO_BOTTOM_THRESHOLD * visible + SLACK;
}

/**
 * 맨 아래 가까이에서 줄 높이가 바뀌면(차단 메시지 펼침, 메뉴 열림 등) 바로 맨 아래로 붙인다.
 *
 * FlashList 2.3.2는 맨 아래 근처인지(`pendingAutoscrollToBottom`)를 스크롤과 렌더 완료 때 기억해 두고,
 * `data`가 바뀌거나 내용 높이가 바뀔 때 맨 아래로 스크롤한다. 그런데 높이 변화 쪽은 마지막 위치 확인에서
 * 100ms가 지나야 실행되고, 줄 높이가 바뀐 렌더의 완료 처리가 바로 그 확인을 다시 해서 늘 건너뛴다.
 * 그래서 기억만 남아 있다가 다음 `data` 변경(15초 상태 갱신 등) 때 아무 조작 없이 목록이 튄다.
 * 높이가 바뀐 그 순간에 같은 조건으로 맨 아래로 붙여, 펼친 내용이 보이고 나중에 튀지 않게 한다.
 */
export function useStickToBottom(scrollToEnd: () => void) {
  const metrics = useRef<Metrics | null>(null);
  const latest = useRef(scrollToEnd);
  useEffect(() => {
    latest.current = scrollToEnd;
  });

  const onScroll = useCallback((event: NativeScrollEvent) => {
    metrics.current = {
      offset: event.contentOffset.y,
      visible: event.layoutMeasurement.height,
      content: event.contentSize.height,
    };
  }, []);

  const onContentSizeChange = useCallback((_width: number, height: number) => {
    const before = metrics.current;
    if (!before || before.content === height) {
      return;
    }
    const after = { ...before, content: height };
    metrics.current = after;
    // 늘어나기 전에 맨 아래였거나(펼침), 줄어든 뒤 맨 아래 근처가 됐으면(FlashList도 그렇게 기억함) 붙인다.
    if (nearBottom(before) || nearBottom(after)) {
      latest.current();
    }
  }, []);

  return { onScroll, onContentSizeChange };
}
