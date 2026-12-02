import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminPenaltyApi } from '@/lib/admin-penalty-api';

export const ADMIN_PENALTIES_KEY = ['admin', 'penalties'] as const;

/** 활성 기록이 있는 사람 한 페이지(0부터). */
export function useAdminPenalties(page: number) {
  return useQuery({
    queryKey: [...ADMIN_PENALTIES_KEY, 'list', page],
    queryFn: () => adminPenaltyApi.summaries(page),
    placeholderData: keepPreviousData,
  });
}

/** 한 사람의 기록. id가 없으면(주소가 잘못됨) 요청하지 않는다. */
export function useRosterPenalties(rosterMemberId: number | null) {
  return useQuery({
    queryKey: [...ADMIN_PENALTIES_KEY, 'roster', rosterMemberId],
    queryFn: () => adminPenaltyApi.ofRoster(rosterMemberId ?? 0),
    enabled: rosterMemberId !== null,
  });
}

/**
 * 기록 하나를 취소한다. 사람별 기록을 다 받은 뒤에 끝낸다:
 * 확인 상자가 그 뒤에 닫혀야 초점이 제목으로 간다. 실패해도 다른 운영진이 먼저 취소했을 수 있어 다시 받는다.
 */
export function useRevokePenalty(onSuccess: () => void) {
  const client = useQueryClient();
  return useAdminMutation(
    async ({ id, reason }: { id: number; reason: string }) => {
      try {
        return await adminPenaltyApi.revoke(id, reason);
      } finally {
        await client.invalidateQueries({ queryKey: ADMIN_PENALTIES_KEY });
      }
    },
    // 회원 표의 블랙리스트 횟수도 바뀐다.
    [['admin', 'members']],
    { success: '블랙리스트 기록을 취소했어요.', onSuccess },
  );
}
