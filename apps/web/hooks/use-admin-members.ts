import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminMemberApi, type MemberListParams } from '@/lib/admin-member-api';
import { runEach, type RunEachResult } from '@/lib/run-each';
import type { MemberResponse } from '@/types/api/member';

export const ADMIN_MEMBERS_KEY = ['admin', 'members'] as const;

/** 회원 큰 표 한 페이지. 조건을 바꾸는 동안 이전 페이지를 그대로 보여 준다. */
export function useAdminMembers(params: MemberListParams) {
  return useQuery({
    queryKey: [...ADMIN_MEMBERS_KEY, params],
    queryFn: () => adminMemberApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export const ADMIN_ROLE_CHANGES_KEY = ['admin', 'role-changes'] as const;

/** 운영진 전부. 키가 회원 표 아래라 회원 화면의 승급·강등이 끝나면 함께 다시 받는다. */
export function useAdminList() {
  return useQuery({
    queryKey: [...ADMIN_MEMBERS_KEY, 'admins'],
    queryFn: adminMemberApi.admins,
  });
}

/** 등급 변경 기록 한 페이지(0부터). */
export function useRoleChanges(page: number) {
  return useQuery({
    queryKey: [...ADMIN_ROLE_CHANGES_KEY, page],
    queryFn: () => adminMemberApi.roleChanges(page),
    placeholderData: keepPreviousData,
  });
}

/**
 * 운영진 한 명을 동호회원으로 내린다. 두 목록을 다 받은 뒤에 끝낸다:
 * 확인 상자가 그 뒤에 닫혀야 사라진 줄 대신 제목으로 초점이 간다.
 */
export function useDemoteAdmin(onSuccess: (member: MemberResponse) => void) {
  const client = useQueryClient();
  return useAdminMutation(
    async (member: MemberResponse) => {
      try {
        await adminMemberApi.changeRole(member.userId, 'MEMBER');
      } finally {
        // 실패해도 다른 운영진이 먼저 바꿨을 수 있으니 다시 받는다.
        await Promise.all([
          client.invalidateQueries({ queryKey: ADMIN_MEMBERS_KEY }),
          client.invalidateQueries({ queryKey: ADMIN_ROLE_CHANGES_KEY }),
        ]);
      }
    },
    [],
    { onSuccess: (_, member) => onSuccess(member) },
  );
}

export type MemberBulkKind = 'promote' | 'demote' | 'revoke';

export interface MemberBulkVariables {
  kind: MemberBulkKind;
  members: MemberResponse[];
}

function writeOne(kind: MemberBulkKind, member: MemberResponse) {
  switch (kind) {
    case 'promote':
      return adminMemberApi.changeRole(member.userId, 'ADMIN');
    case 'demote':
      return adminMemberApi.changeRole(member.userId, 'MEMBER');
    case 'revoke':
      return adminMemberApi.revoke(member.userId);
  }
}

/**
 * 고른 회원에게 같은 작업을 하나씩 한다. 일부가 실패해도 거부하지 않고 결과를 돌려준다(알림은 화면이 이름별로 띄운다).
 * 목록은 다 받은 뒤에 끝낸다: 확인 상자가 그 뒤에 닫혀야 사라진 줄 대신 제목으로 초점이 간다.
 */
export function useMemberBulkWrite(
  onSuccess: (result: RunEachResult<MemberResponse>, variables: MemberBulkVariables) => void,
) {
  const client = useQueryClient();
  return useAdminMutation(
    async ({ kind, members }: MemberBulkVariables) => {
      const result = await runEach(members, (member) => writeOne(kind, member));
      await client.invalidateQueries({ queryKey: ADMIN_MEMBERS_KEY });
      return result;
    },
    // 회원 목록은 위에서 기다려 받았으니 처리할 일과 운영진 화면의 등급 변경 기록만 더 무효화한다.
    [['admin', 'todo'], ADMIN_ROLE_CHANGES_KEY],
    { onSuccess },
  );
}
