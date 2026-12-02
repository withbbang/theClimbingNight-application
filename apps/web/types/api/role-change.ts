import type { Role } from './user';

/** 등급 변경 기록 한 줄. 탈퇴한 회원의 닉네임은 null. */
export interface RoleChangeLogResponse {
  id: number;
  actorId: number;
  actorNickname: string | null;
  targetId: number;
  targetNickname: string | null;
  fromRole: Role;
  toRole: Role;
  createdAt: string;
}
