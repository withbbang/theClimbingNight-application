import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useToast } from '@/components/admin/Toast';
import { isAuthRequired } from '@/lib/api-error';
import { errorMessage as defaultErrorMessage } from '@/lib/error-message';

interface AdminMutationOptions<TData, TVariables> {
  /** 성공하면 보일 알림. */
  success?: string;
  onSuccess?: (data: TData, variables: TVariables) => void;
  /** 실패 알림 문구. 응답을 받지 못한 경우처럼 화면마다 달리 알려야 할 때 준다. */
  errorMessage?: (error: unknown) => string;
}

/**
 * 운영진의 쓰기. 다른 운영진이 먼저 처리했을 수 있으니 실패해도 다시 받는다(앱과 같은 규칙).
 * 401은 알림만 띄우고 다시 받지는 않는다(세션을 확인해 끝났으면 AdminShell이 로그인 화면으로 보낸다).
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
      toast.show((opts.errorMessage ?? defaultErrorMessage)(error), 'error');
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
