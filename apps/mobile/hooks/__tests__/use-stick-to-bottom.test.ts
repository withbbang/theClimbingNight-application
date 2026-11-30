import type { NativeScrollEvent } from 'react-native';

import { renderHook } from '@testing-library/react-native';

import { useStickToBottom } from '@/hooks/use-stick-to-bottom';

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

it('sticks to the bottom when a row near the bottom grows (unfolded message)', async () => {
  // given: 맨 아래
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1400, 2000));

  // when: 차단 메시지를 펼쳐 줄이 400 늘어남(FlashList 기준으로는 더 이상 맨 아래 근처가 아님)
  stick.onContentSizeChange(400, 2400);

  // then
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});

it('sticks to the bottom when content shrinks into the bottom zone', async () => {
  // given: 맨 아래에서 200 위
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1200, 2000));

  // when: 아래쪽 메시지가 짧아져(삭제된 메시지 등) 맨 아래 근처가 됨
  stick.onContentSizeChange(400, 1900);

  // then
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});

it('leaves the position alone when reading far above the bottom', async () => {
  // given
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(200, 2000));

  // when
  stick.onContentSizeChange(400, 2400);
  stick.onContentSizeChange(400, 2300);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('does nothing before the first scroll event or when the height is unchanged', async () => {
  // given
  const { scrollToEnd, stick } = await setup();

  // when: 첫 배치 측정 중
  stick.onContentSizeChange(400, 2000);
  stick.onScroll(scrolled(1400, 2000));
  stick.onContentSizeChange(400, 2000);

  // then
  expect(scrollToEnd).not.toHaveBeenCalled();
});

it('compares each change with the height after the previous change', async () => {
  // given: 맨 아래에서 펼쳐 붙인 뒤
  const { scrollToEnd, stick } = await setup();
  stick.onScroll(scrolled(1400, 2000));
  stick.onContentSizeChange(400, 2400);

  // when: 스크롤 이벤트 없이 또 늘어남(맨 아래로 가는 중). 이전 높이 기준 400 위라 붙이지 않는다
  stick.onContentSizeChange(400, 2800);

  // then
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});
