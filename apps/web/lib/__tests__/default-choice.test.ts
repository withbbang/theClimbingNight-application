import { defaultChoice } from '@/lib/default-choice';
import type { MembershipReviewItemResponse } from '@/types/api/membership';
import type { RosterCandidateResponse } from '@/types/api/roster';

const roster = (id: number): RosterCandidateResponse => ({
  id,
  somoimNickname: `명부${id}`,
  note: null,
  source: 'IMPORT',
});

const request = (
  candidates: RosterCandidateResponse[],
  bulkApprovable: boolean,
): MembershipReviewItemResponse => ({
  id: 1,
  user: { id: 9, nickname: '크림프장인', role: 'USER' },
  somoimNickname: '크림프',
  status: 'PENDING',
  rejectReason: null,
  createdAt: '2026-12-01T19:00:00+09:00',
  candidates,
  bulkApprovable,
});

it('picks a new roster entry when there is no candidate', () => {
  expect(defaultChoice(request([], false))).toBe('NEW');
});

it('picks the only candidate when it can be approved in bulk', () => {
  const only = roster(12);
  expect(defaultChoice(request([only], true))).toBe(only);
});

it('leaves the choice empty when another request waits for the same candidate', () => {
  expect(defaultChoice(request([roster(12)], false))).toBeNull();
});

it('leaves the choice empty when candidates conflict', () => {
  expect(defaultChoice(request([roster(12), roster(13)], false))).toBeNull();
});
