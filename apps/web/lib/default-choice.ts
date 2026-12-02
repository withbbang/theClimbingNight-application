import type { MembershipReviewItemResponse } from '@/types/api/membership';
import type { RosterCandidateResponse } from '@/types/api/roster';

/** 승인할 때 이을 명부. `'NEW'`는 새 명부 항목, null은 아직 고르지 않음. */
export type Choice = RosterCandidateResponse | 'NEW' | null;

/** 후보가 하나인데 일괄 승인할 수 없으면 다른 신청도 같은 명부를 기다린다. */
export const isContested = ({ candidates, bulkApprovable }: MembershipReviewItemResponse) =>
  candidates.length === 1 && !bulkApprovable;

/** 앱 RequestCard와 같은 규칙: 후보가 없으면 새 항목, 하나면 그 명부, 여럿이거나 겹치면 운영진이 고른다. */
export function defaultChoice(request: MembershipReviewItemResponse): Choice {
  const { candidates } = request;
  if (candidates.length === 0) {
    return 'NEW';
  }
  return candidates.length === 1 && !isContested(request) ? candidates[0] : null;
}
