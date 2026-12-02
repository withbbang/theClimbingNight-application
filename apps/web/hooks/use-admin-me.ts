import { useQuery } from '@tanstack/react-query';

import { adminAuthApi } from '@/lib/admin-auth-api';

/** 로그인한 운영진 조회의 키. 세션을 다시 확인할 때도 같은 키로 받아 요청을 하나로 모은다. */
export const ADMIN_ME_KEY = ['admin', 'me'] as const;

/** 로그인한 운영진. 로그인 화면이 성공하면 같은 키에 넣어 두어 다시 받지 않는다. */
export function useAdminMe() {
  return useQuery({ queryKey: ADMIN_ME_KEY, queryFn: adminAuthApi.me });
}
