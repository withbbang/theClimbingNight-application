import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminMembershipApi } from '@/lib/admin-membership-api';
import { ApiError } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';
import type {
  BulkApproveResponse,
  MembershipApproveRequest,
  MembershipReviewItemResponse,
} from '@/types/api/membership';

export const ADMIN_REQUESTS_KEY = ['admin', 'requests'] as const;
// 승인하면 처리할 일 건수(레일 배지 포함)와 회원 표, 명부(새 항목·연결 상태)가 바뀐다.
const AFFECTED_KEYS = [
  ['admin', 'todo'],
  ['admin', 'members'],
  ['admin', 'roster'],
  ['admin', 'roster-members'],
];

/** 승인 대기 한 페이지(0부터). 페이지를 넘기는 동안 이전 페이지를 그대로 보여 준다. */
export function useAdminRequests(page: number) {
  return useQuery({
    queryKey: [...ADMIN_REQUESTS_KEY, page],
    queryFn: () => adminMembershipApi.pending(page),
    placeholderData: keepPreviousData,
  });
}

/** 다른 명부 찾기. 빈 검색어는 보내지 않는다. */
export function useRosterSearch(q: string) {
  return useQuery({
    queryKey: ['admin', 'roster-members', 'unlinked', q],
    queryFn: () => adminMembershipApi.searchRoster(q),
    enabled: q !== '',
  });
}

/**
 * 성공이든 실패든 목록을 다 받은 뒤에 끝낸다. 다른 운영진이 먼저 처리했으면(409) 그 줄이 사라진다.
 * 그 뒤에 끝나야 화면이 사라진 줄 대신 제목으로 초점을 옮기고 확인 상자를 닫는다.
 */
function useRefetchAfter() {
  const client = useQueryClient();
  return async <T>(write: () => Promise<T>) => {
    try {
      return await write();
    } finally {
      await client.invalidateQueries({ queryKey: ADMIN_REQUESTS_KEY });
    }
  };
}

export interface ApproveVariables {
  request: MembershipReviewItemResponse;
  body: MembershipApproveRequest;
}

export function useApproveRequest(onSuccess: (variables: ApproveVariables) => void) {
  const refetchAfter = useRefetchAfter();
  return useAdminMutation(
    ({ request, body }: ApproveVariables) =>
      refetchAfter(() => adminMembershipApi.approve(request.id, body)),
    AFFECTED_KEYS,
    { onSuccess: (_, variables) => onSuccess(variables) },
  );
}

export interface RejectVariables {
  request: MembershipReviewItemResponse;
  reason: string;
}

export function useRejectRequest(onSuccess: (variables: RejectVariables) => void) {
  const refetchAfter = useRefetchAfter();
  return useAdminMutation(
    ({ request, reason }: RejectVariables) =>
      refetchAfter(() => adminMembershipApi.reject(request.id, reason)),
    AFFECTED_KEYS,
    { onSuccess: (_, variables) => onSuccess(variables) },
  );
}

/**
 * 일괄 승인은 응답을 받지 못해도 서버에서 끝까지 돌 수 있다. 그때는 다시 누르라고 하지 않고 목록을 보라고 한다.
 */
export function bulkApproveErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'CLIENT_TIMEOUT' || error.code === 'CLIENT_BAD_RESPONSE') {
      return '처리 중일 수 있어요. 잠시 뒤 목록을 새로고침해 주세요.';
    }
    if (error.code === 'CLIENT_NETWORK') {
      return '처리됐는지 확인하지 못했어요. 연결을 확인하고 목록을 새로고침해 주세요.';
    }
  }
  return errorMessage(error);
}

export function useBulkApprove(onSuccess: (result: BulkApproveResponse) => void) {
  const refetchAfter = useRefetchAfter();
  return useAdminMutation(
    () => refetchAfter(() => adminMembershipApi.bulkApprove()),
    AFFECTED_KEYS,
    { onSuccess, errorMessage: bulkApproveErrorMessage },
  );
}
