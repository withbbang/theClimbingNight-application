import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Pagination } from '@/components/ui/Pagination';

it('moves between pages and shows the position', async () => {
  // given
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Pagination page={0} totalPages={3} onChange={onChange} />);

  // then
  expect(screen.getByText('1 / 3')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '이전' })).toBeDisabled();

  await user.click(screen.getByRole('button', { name: '다음' }));
  expect(onChange).toHaveBeenCalledWith(1);
});

it('disables next on the last page', () => {
  render(<Pagination page={2} totalPages={3} onChange={vi.fn()} />);

  expect(screen.getByRole('button', { name: '다음' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '이전' })).toBeEnabled();
});
