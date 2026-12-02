import type { ReactElement } from 'react';

import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

/** 움직임을 건너뛰고 끝 상태로 바로 보여 준다. 나가는 움직임도 기다리지 않아 사라짐을 바로 확인할 수 있다. */
export function renderWithMotion(ui: ReactElement) {
  return render(<MotionConfig skipAnimations>{ui}</MotionConfig>);
}
