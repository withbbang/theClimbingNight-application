import type { Role } from './user';

/** 참석률을 세는 기간. 분기는 지금 분기다. */
export type MemberPeriod = 'MONTH' | 'QUARTER' | 'YEAR' | 'ALL';

export interface MemberAttendance {
  attended: number;
  total: number;
  /** 백분율(예: 68.75). 기간 안에 기록이 없으면 null. */
  rate: number | null;
}

export interface MemberPenalties {
  total: number;
  /** 최근 3개월. */
  recent: number;
}

export interface MemberResponse {
  userId: number;
  nickname: string;
  role: Role;
  /** 명부와 연결되지 않았으면 null. */
  rosterMemberId: number | null;
  somoimNickname: string | null;
  /** 앱 가입 시각. */
  joinedAt: string;
  attendance: MemberAttendance;
  penalties: MemberPenalties;
}

export interface RoleChangeResponse {
  userId: number;
  role: Role;
}
