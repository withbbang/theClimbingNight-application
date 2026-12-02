import { useQuery } from '@tanstack/react-query';

import { adminAuthApi } from '@/lib/admin-auth-api';

/** 로그인한 운영진. 로그인 화면이 성공하면 같은 키에 넣어 두어 다시 받지 않는다. */
export function useAdminMe() {
  return useQuery({ queryKey: ['admin', 'me'], queryFn: adminAuthApi.me });
}
