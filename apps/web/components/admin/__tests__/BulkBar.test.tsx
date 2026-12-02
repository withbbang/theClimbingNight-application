import { act, render, screen, waitFor } from '@testing-library/react';

import { MotionConfig } from 'motion/react';

import { BulkBar } from '@/components/admin/BulkBar';
import { renderWithMotion } from '@/test-utils/motion';

it('hides the bar when count is 0', () => {
  renderWithMotion(
    <BulkBar count={0}>
      <button type="button">자격 해제</button>
    </BulkBar>,
  );

  expect(screen.queryByRole('region', { name: '고른 줄 작업' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '자격 해제' })).not.toBeInTheDocument();
});

it('announces the first selection from an always-present live region', () => {
  // given
  const { container, rerender } = renderWithMotion(
    <BulkBar count={0}>
      <button type="button">자격 해제</button>
    </BulkBar>,
  );
  const live = container.querySelector('[aria-live="polite"]');
  expect(live).toBeInTheDocument();
  expect(live).toHaveClass('sr-only');
  expect(live).toBeEmptyDOMElement();

  // when
  act(() =>
    rerender(
      <MotionConfig skipAnimations>
        <BulkBar count={1}>
          <button type="button">자격 해제</button>
        </BulkBar>
      </MotionConfig>,
    ),
  );

  // then
  expect(container.querySelector('[aria-live="polite"]')).toBe(live);
  expect(live).toHaveTextContent('1명 골랐어요');
});

it('shows the count', () => {
  renderWithMotion(
    <BulkBar count={2}>
      <button type="button">자격 해제</button>
    </BulkBar>,
  );

  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toHaveTextContent('2명 골랐어요');
  expect(screen.getByRole('button', { name: '자격 해제' })).toBeInTheDocument();
});

it('uses the given unit', () => {
  renderWithMotion(
    <BulkBar count={3} unit="개">
      <button type="button">삭제</button>
    </BulkBar>,
  );

  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toHaveTextContent('3개 골랐어요');
});

it('uses the rail focus outline', () => {
  renderWithMotion(
    <BulkBar count={1}>
      <button type="button">자격 해제</button>
    </BulkBar>,
  );

  // 남색 막대 위에서 초점 외곽선을 밝게 바꾸는 규칙(globals.css .on-rail)을 받는다.
  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toHaveClass('on-rail');
});

/** 나가는 움직임을 실제로 돌려 막대가 잠시 남아 있게 한다(skipAnimations는 바로 지워 버린다). */
function leavingBar() {
  const bar = (count: number) => (
    <BulkBar count={count}>
      <button type="button">자격 해제</button>
    </BulkBar>
  );
  const view = render(bar(2));
  const region = () => screen.getByRole('region', { name: '고른 줄 작업' });
  const first = region();
  view.rerender(bar(0));
  return { bar, rerender: view.rerender, region, first };
}

it('marks the bar inert while it is leaving', () => {
  // given
  const { region } = leavingBar();

  // then
  expect(region()).toHaveAttribute('inert');
});

it('brings the same bar back and drops inert when picked again while it is leaving', async () => {
  // given
  const { bar, rerender, region, first } = leavingBar();

  // when
  rerender(bar(1));

  // then
  await waitFor(() => expect(region()).not.toHaveAttribute('inert'));
  expect(region()).toBe(first);
  expect(region()).toHaveTextContent('1명 골랐어요');
});
