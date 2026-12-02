export type AttendanceResult = 'ATTENDED' | 'EXCUSED' | 'NO_SHOW';

export interface AttendanceResponse {
  id: number;
  meetupId: number;
  rosterMemberId: number;
  result: AttendanceResult;
  source: 'AUTO' | 'ADMIN' | 'IMPORT';
}
