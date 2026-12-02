import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SectionError } from '@/components/admin/SectionError';
import { ApiError } from '@/lib/api-error';

it('shows the title and the error message, and retries on click', async () => {
  // given
  const onRetry = vi.fn();
  const user = userEvent.setup();
  render(
    <SectionError
      title="회원 목록을 불러오지 못했어요"
      error={new ApiError('COMMON_CONFLICT', '이미 처리됐어요.', 409)}
      onRetry={onRetry}
    />,
  );
  expect(screen.getByText('회원 목록을 불러오지 못했어요')).toBeInTheDocument();
  expect(screen.getByText('이미 처리됐어요.')).toBeInTheDocument();

  // when
  await user.click(screen.getByRole('button', { name: '다시 시도' }));

  // then
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('falls back to a generic title', () => {
  render(<SectionError error={new Error('boom')} onRetry={() => undefined} />);

  expect(screen.getByText('불러오지 못했어요')).toBeInTheDocument();
});
