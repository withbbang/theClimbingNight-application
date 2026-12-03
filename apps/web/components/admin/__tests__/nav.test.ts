import { ADMIN_NAV, isCurrent } from '@/components/admin/nav';

it('puts 블랙리스트 in the 동호회원 group and treats its detail path as current', () => {
  const group = ADMIN_NAV.find((entry) => entry.group === '동호회원');
  expect(group?.items.map((item) => item.href)).toContain('/admin/penalties');
  expect(isCurrent('/admin/penalties', '/admin/penalties/5')).toBe(true);
  expect(isCurrent('/admin', '/admin/penalties/5')).toBe(false);
});

it('puts 공지 in the 운영 group right after 벙', () => {
  const group = ADMIN_NAV.find((entry) => entry.group === '운영');
  const hrefs = group?.items.map((item) => item.href);
  expect(hrefs?.indexOf('/admin/notices')).toBe((hrefs?.indexOf('/admin/meetups') ?? -2) + 1);
});

it('puts 문의 in the 운영 group right after 공지 with the inquiries badge', () => {
  const items = ADMIN_NAV.find((entry) => entry.group === '운영')?.items ?? [];
  const index = items.findIndex((item) => item.href === '/admin/inquiries');
  expect(index).toBe(items.findIndex((item) => item.href === '/admin/notices') + 1);
  expect(items[index].badge).toBe('inquiries');
});

it('puts 신고 in the 운영 group right after 문의 with the reports badge', () => {
  const items = ADMIN_NAV.find((entry) => entry.group === '운영')?.items ?? [];
  expect(items.map((item) => item.href)).toEqual([
    '/admin/meetups',
    '/admin/notices',
    '/admin/inquiries',
    '/admin/reports',
    '/admin/admins',
    '/admin/settings',
  ]);
  expect(items[3].badge).toBe('reports');
});
