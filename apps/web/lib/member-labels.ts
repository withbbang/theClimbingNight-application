import type { MemberResponse } from '@/types/api/member';

export const ROLE_LABEL: Record<MemberResponse['role'], string> = {
  ADMIN: '운영진',
  MEMBER: '동호회원',
  USER: '일반회원',
};
