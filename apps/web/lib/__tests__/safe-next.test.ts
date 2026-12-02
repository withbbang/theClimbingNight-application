import { safeNext } from '@/lib/safe-next';

it('keeps /admin/members?page=2', () => {
  expect(safeNext('/admin/members?page=2')).toBe('/admin/members?page=2');
});

it.each(['/admin', '/admin?tab=1', '/admin/', '/admin/members?q=%ED%95%9C'])('keeps %s', (next) => {
  expect(safeNext(next)).toBe(next);
});

it.each([
  null,
  '',
  '/',
  '//evil.com',
  '/\\evil.com',
  '\\\\evil.com',
  'https://evil.com',
  'javascript:alert(1)',
  '/admin/login',
  '/admin/login?next=/admin',
  '/app/notices',
  '/admin.evil.com',
  '/administrator',
  '/admin//evil.com',
  '/admin/../notices',
  '/admin/\\evil.com',
  '/admin\n//evil.com',
  '/admin/%2e%2e/notices',
  '/admin/.%2E/x',
  '/admin/%2E/login',
  '/admin/%2E%2e/admin/login',
])('falls back to /admin for %s', (next) => {
  expect(safeNext(next)).toBe('/admin');
});
