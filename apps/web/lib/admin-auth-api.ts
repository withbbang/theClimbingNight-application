import { adminFetch } from '@/lib/api';
import type { UserResponse } from '@/types/api/user';

/** 공백·`-`를 빼고 대문자로 맞춘다. API도 같은 정규화를 한다. */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export const adminAuthApi = {
  login: (code: string) =>
    adminFetch<UserResponse>('/web-sessions', { method: 'POST', body: { code } }),
  logout: () => adminFetch<void>('/web-sessions/current', { method: 'DELETE' }),
  logoutAll: () => adminFetch<void>('/web-sessions', { method: 'DELETE' }),
  me: () => adminFetch<UserResponse>('/users/me'),
};
