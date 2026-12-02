import { screen } from '@testing-library/react';

import { BulkBar } from '@/components/admin/BulkBar';
import { renderWithMotion } from '@/test-utils/motion';

it('renders nothing when count is 0', () => {
  const { container } = renderWithMotion(
    <BulkBar count={0}>
      <button type="button">자격 해제</button>
    </BulkBar>,
  );

  expect(container).toBeEmptyDOMElement();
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
