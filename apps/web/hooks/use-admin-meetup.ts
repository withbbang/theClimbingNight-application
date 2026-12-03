import { useQuery } from '@tanstack/react-query';

import { ADMIN_MEETUPS_KEY, meetupKeys } from '@/hooks/use-admin-meetups';
import { ADMIN_MEMBERS_KEY } from '@/hooks/use-admin-members';
import { ADMIN_PENALTIES_KEY } from '@/hooks/use-admin-penalties';
import { ADMIN_TODO_KEY } from '@/hooks/use-admin-todo';
import { useAdminMutation, type AdminMutationOptions } from '@/hooks/use-admin-mutation';
import { adminMeetupApi } from '@/lib/admin-meetup-api';

/** 벙 한 건의 신청자(확정→대기→취소·내보냄 순, 참석 기록 포함). */
export function useAdminMeetupApplications(id: number) {
  return useQuery({
    queryKey: meetupKeys.applications(id),
    queryFn: () => adminMeetupApi.applications(id),
  });
}

/**
 * 벙 상세 화면의 쓰기. 성공·실패 모두 벙과 신청자를 다시 받은 뒤에 끝난다(다른 운영진이 먼저 바꿨거나 벙이 그새 시작했을 수 있다).
 * 달 목록과 처리할 일은 기다리지 않고 무효화만 한다.
 */
export function useMeetupWrite<TData, TVariables = void>(
  meetupId: number,
  mutationFn: (variables: TVariables) => Promise<TData>,
  opts: Omit<AdminMutationOptions<TData, TVariables>, 'awaitInvalidate'> = {},
) {
  return useAdminMutation(mutationFn, [
    [...ADMIN_MEETUPS_KEY, 'list'],
    ADMIN_TODO_KEY,
    // 늦은 취소 기록·노쇼 보정·되돌리기는 블랙리스트(기록 화면)와 회원 표의 횟수를 바꾼다.
    ADMIN_PENALTIES_KEY,
    ADMIN_MEMBERS_KEY,
  ], {
    ...opts,
    // 상세 키(['admin','meetups',id])가 신청자 키의 앞부분이라 하나로 둘 다 다시 받는다. 둘을 따로 주면 신청자를 두 번 받는다.
    awaitInvalidate: [meetupKeys.detail(meetupId)],
  });
}
