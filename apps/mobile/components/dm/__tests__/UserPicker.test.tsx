import { render, screen } from '@testing-library/react-native';

import { UserPicker } from '@/components/dm/UserPicker';
import type { UserSearchResponse } from '@/types/api/dm';

jest.mock('@/hooks/use-dm', () => ({
  useUserSearch: () => ({ data: undefined, isPending: false, isError: false, isSuccess: false }),
}));

const user = (id: number): UserSearchResponse => ({ id, nickname: `회원${id}`, avatarUrl: null });

const show = (selected: UserSearchResponse[], max?: number) =>
  render(<UserPicker selected={selected} onChange={() => {}} max={max} />);

it('tells the limit when the selection is full', async () => {
  await show([user(1), user(2)], 2);

  expect(screen.getByText('최대 2명까지 고를 수 있어요')).toBeOnTheScreen();
});

it('says the room is full when nobody can be added', async () => {
  await show([], 0);

  expect(screen.getByText('방이 가득 찼어요')).toBeOnTheScreen();
});

it('shows no limit notice while there is room', async () => {
  await show([user(1)], 2);

  expect(screen.queryByText(/최대/)).toBeNull();
});

it('shows no limit notice without a max', async () => {
  await show([user(1), user(2), user(3)]);

  expect(screen.queryByText(/최대/)).toBeNull();
});
