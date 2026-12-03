import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { ADMIN_MEETUPS_KEY } from '@/hooks/use-admin-meetups';
import { ADMIN_MEMBERS_KEY } from '@/hooks/use-admin-members';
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
 * 닫을지는 화면이 다시 받은 기록을 보고 정한다.
 */
export function useRevokePenalty() {
  return useAdminMutation(
    ({ id, reason }: { id: number; reason: string }) => adminPenaltyApi.revoke(id, reason),
    // 회원 표의 블랙리스트 횟수와 벙 상세의 참석 기록도 바뀐다.
    [ADMIN_MEMBERS_KEY, ADMIN_MEETUPS_KEY],
    { success: '블랙리스트 기록을 취소했어요.', awaitInvalidate: [ADMIN_PENALTIES_KEY] },
  );
}
