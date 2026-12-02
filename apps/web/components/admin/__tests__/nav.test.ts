import { ADMIN_NAV, isCurrent } from '@/components/admin/nav';

it('puts 블랙리스트 in the 동호회원 group and treats its detail path as current', () => {
  const group = ADMIN_NAV.find((entry) => entry.group === '동호회원');
  expect(group?.items.map((item) => item.href)).toContain('/admin/penalties');
  expect(isCurrent('/admin/penalties', '/admin/penalties/5')).toBe(true);
  expect(isCurrent('/admin', '/admin/penalties/5')).toBe(false);
});
