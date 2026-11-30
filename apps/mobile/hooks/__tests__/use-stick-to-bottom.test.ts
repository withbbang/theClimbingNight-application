import type { NativeScrollEvent } from 'react-native';

import { renderHook } from '@testing-library/react-native';

import { STICK_WINDOW_MS, useStickToBottom } from '@/hooks/use-stick-to-bottom';

/** 보이는 높이 600 → 맨 아래 근처는 120 + 여유 24 안쪽. */
const scrolled = (offset: number, content: number) =>
  ({
    contentOffset: { x: 0, y: offset },
    layoutMeasurement: { width: 400, height: 600 },
    contentSize: { width: 400, height: content },
  }) as NativeScrollEvent;

async function setup() {
  const scrollToEnd = jest.fn();
  const { result } = await renderHook(() => useStickToBottom(scrollToEnd));
  return { scrollToEnd, stick: result.current };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('does nothing on a height change it did not cause (rows above measured while near the bottom)', async () => {
  // given: 맨 아래에서 조금 올라간 상태
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1350, 2000));

  // when: 위쪽 줄이 처음 측정되며 높이가 바뀜
  stick.onContentSizeChange(400, 2100);
  stick.onContentSizeChange(400, 2050);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('sticks to the bottom when a row unfolded near the bottom grows', async () => {
  // given: 맨 아래
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1400, 2000));

  // when: 차단 메시지를 펼쳐 줄이 400 늘어남
  stick.arm();
  stick.onContentSizeChange(400, 2400);

  // then
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});

it('only sticks within the window after unfolding', async () => {
  // given
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1400, 2000));
  stick.arm();

  // when: 측정이 늦게 와 창이 지남
  jest.advanceTimersByTime(STICK_WINDOW_MS + 1);
  stick.onContentSizeChange(400, 2400);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('does not stick when unfolding far above the bottom', async () => {
  // given
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(200, 2000));

  // when
  stick.arm();
  stick.onContentSizeChange(400, 2400);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('does not stick while the user is dragging or the list is still moving', async () => {
  // given: 펼친 직후
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1400, 2000));
  stick.arm();

  // when: 사용자가 끌기 시작
  stick.onScrollBeginDrag();
  stick.onContentSizeChange(400, 2400);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();

  // when: 손을 뗀 뒤 관성 스크롤 중 다시 펼침
  stick.onScrollEndDrag();
  stick.onMomentumScrollBegin();
  stick.arm();
  stick.onContentSizeChange(400, 2800);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('does nothing before the first scroll event', async () => {
  // given
  const { scrollToEnd, stick } = await setup();

  // when
  stick.arm();
  stick.onContentSizeChange(400, 2000);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});
