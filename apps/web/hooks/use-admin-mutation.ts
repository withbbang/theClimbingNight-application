import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useToast } from '@/components/admin/Toast';
import { isAuthRequired } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';

interface AdminMutationOptions<TData, TVariables> {
  /** 성공하면 보일 알림. */
  success?: string;
  onSuccess?: (data: TData, variables: TVariables) => void;
}

/**
 * 운영진의 쓰기. 다른 운영진이 먼저 처리했을 수 있으니 실패해도 다시 받는다(앱과 같은 규칙).
 * 401은 알림도 다시 받기도 하지 않고 AdminShell에 맡긴다(세션을 확인해 끝났으면 로그인 화면으로 보낸다).
 */
export function useAdminMutation<TData, TVariables = void>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  invalidate: QueryKey[],
  opts: AdminMutationOptions<TData, TVariables> = {},
) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn,
    onSuccess: (data, variables) => {
      if (opts.success) {
        toast.show(opts.success, 'success');
      }
      opts.onSuccess?.(data, variables);
    },
    onError: (error) => {
      if (!isAuthRequired(error)) {
        toast.show(errorMessage(error), 'error');
      }
    },
    onSettled: (_data, error) => {
      if (isAuthRequired(error)) {
        return;
      }
      for (const queryKey of invalidate) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}
