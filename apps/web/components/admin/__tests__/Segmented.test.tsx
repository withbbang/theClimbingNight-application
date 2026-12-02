import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Segmented } from '@/components/admin/Segmented';

const OPTIONS: { value: boolean | null; label: string }[] = [
  { value: null, label: '전체' },
  { value: true, label: '연결됨' },
  { value: false, label: '안 됨' },
];

it('marks only the chosen option as pressed inside a labelled group', () => {
  render(<Segmented label="앱 연결" options={OPTIONS} value={false} onChange={() => undefined} />);

  const group = screen.getByRole('group', { name: '앱 연결' });
  expect(group).toContainElement(screen.getByRole('button', { name: '안 됨' }));
  expect(screen.getByRole('button', { name: '안 됨' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '전체' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: '연결됨' })).toHaveAttribute('aria-pressed', 'false');
});

it('reports a new choice but ignores the chosen one', async () => {
  // given
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(<Segmented label="앱 연결" options={OPTIONS} value={null} onChange={onChange} />);

  // when
  await user.click(screen.getByRole('button', { name: '전체' }));
  await user.click(screen.getByRole('button', { name: '연결됨' }));

  // then
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith(true);
});
