import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminRosterApi, type RosterListParams } from '@/lib/admin-roster-api';
import { ApiError } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';
import type { RosterImportResponse } from '@/types/api/roster';

export const ADMIN_ROSTER_KEY = ['admin', 'roster'] as const;
// 승인 대기 화면의 명부 찾기와 후보도 명부를 읽는다.
const READERS_KEYS = [
  ['admin', 'roster-members'],
  ['admin', 'requests'],
];
const AFFECTED_KEYS = [ADMIN_ROSTER_KEY, ...READERS_KEYS];

export function useAdminRoster(params: RosterListParams) {
  return useQuery({
    queryKey: [...ADMIN_ROSTER_KEY, params],
    queryFn: () => adminRosterApi.search(params),
    placeholderData: keepPreviousData,
  });
}

/**
 * 메모를 저장하고 명부 표를 다 받은 뒤에 끝낸다: 편집을 그 뒤에 닫아야 옛 메모가 잠깐 보이지 않는다.
 */
export function useUpdateNote(onSuccess: (id: number) => void) {
  const client = useQueryClient();
  return useAdminMutation(
    async ({ id, note }: { id: number; note: string | null }) => {
      try {
        return await adminRosterApi.updateNote(id, note);
      } finally {
        await client.invalidateQueries({ queryKey: ADMIN_ROSTER_KEY });
      }
    },
    // 명부 표는 위에서 기다려 받았으니 나머지만 무효화한다.
    READERS_KEYS,
    { success: '메모를 저장했어요.', onSuccess: (_, { id }) => onSuccess(id) },
  );
}

/** 응답을 받지 못했어도 서버에서는 올라갔을 수 있다. */
export function importErrorMessage(error: unknown) {
  if (
    error instanceof ApiError &&
    (error.code === 'CLIENT_TIMEOUT' ||
      error.code === 'CLIENT_BAD_RESPONSE' ||
      error.code === 'CLIENT_NETWORK')
  ) {
    return '올라갔는지 확인하지 못했어요. 명부를 검색해 본 뒤 다시 올려 주세요.';
  }
  return errorMessage(error);
}

export function useImportCsv(onSuccess: (result: RosterImportResponse) => void) {
  return useAdminMutation((file: File) => adminRosterApi.importCsv(file), AFFECTED_KEYS, {
    onSuccess,
    errorMessage: importErrorMessage,
  });
}
