import { screen } from '@testing-library/react';

import AdminMembersPage from '@/app/admin/(console)/members/page';
import AdminRosterPage from '@/app/admin/(console)/roster/page';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { mockServer } from '@/test-utils/server';

it('gives the roster page a focusable h1 like the other screens', () => {
  // given
  mockServer({});

  // when
  renderAdmin(<AdminRosterPage />);

  // then
  const heading = screen.getByRole('heading', { level: 1, name: '명부' });
  expect(heading).toHaveAttribute('tabindex', '-1');
});

it('remounts the member table when the role in the URL changes', async () => {
  // when
  const member = await AdminMembersPage({ searchParams: Promise.resolve({ role: 'MEMBER' }) });
  const all = await AdminMembersPage({ searchParams: Promise.resolve({}) });

  // then
  expect(member.key).toBe('MEMBER');
  expect(all.key).toBe('all');
});
