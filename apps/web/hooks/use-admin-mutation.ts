import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useToast } from '@/components/admin/Toast';
import { isAuthRequired } from '@/lib/api-error';
import { errorMessage as defaultErrorMessage } from '@/lib/error-message';

export interface AdminMutationOptions<TData, TVariables> {
  /** 같은 키로 `useIsMutating`을 걸어 다른 곳에서 진행 중인지 본다. */
  mutationKey?: QueryKey;
  /** 성공하면 보일 알림. */
  success?: string;
  onSuccess?: (data: TData, variables: TVariables) => void;
  /** 실패 알림 문구. 응답을 받지 못한 경우나 누구의 일인지 붙일 때처럼 화면마다 달리 알려야 할 때 준다. */
  errorMessage?: (error: unknown, variables: TVariables) => string;
  /**
   * 쓰기가 끝나면(성공·실패 모두) 이 키들을 무효화하고 다시 받기를 기다린 뒤에 끝낸다.
   * 확인 상자·편집이 새 목록을 받은 뒤 닫혀야 사라진 줄 대신 제목으로 초점이 가고 옛 값이 잠깐 보이지 않는다.
   * `mutate`에 준 콜백도 그 뒤에 불리니 다시 받은 캐시를 읽을 수 있다. 401이면 다시 받지 않는다.
   */
  awaitInvalidate?: QueryKey[];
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
  const { awaitInvalidate } = opts;

  const refetch = (keys: QueryKey[]) =>
    Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));

  return useMutation({
    mutationKey: opts.mutationKey,
    mutationFn: awaitInvalidate
      ? async (variables: TVariables) => {
          let data: TData;
          try {
            data = await mutationFn(variables);
          } catch (error) {
            if (!isAuthRequired(error)) {
              await refetch(awaitInvalidate);
            }
            throw error;
          }
          await refetch(awaitInvalidate);
          return data;
        }
      : mutationFn,
    onSuccess: (data, variables) => {
      if (opts.success) {
        toast.show(opts.success, 'success');
      }
      opts.onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      toast.show(opts.errorMessage?.(error, variables) ?? defaultErrorMessage(error), 'error');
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
