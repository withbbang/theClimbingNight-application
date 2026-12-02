import { apiFetch } from '@/lib/api';
import type { WebLoginCodeResponse } from '@/types/api/web-login';

export const webLoginApi = {
  create() {
    return apiFetch<WebLoginCodeResponse>('/web-login-codes', { method: 'POST' });
  },
};
