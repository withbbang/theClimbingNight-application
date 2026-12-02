import { adminFetch } from '@/lib/api';
import type { AttendanceResponse, AttendanceResult } from '@/types/api/attendance';
import type {
  MeetupApplicationAdminResponse,
  MeetupCopyRequest,
  MeetupDetailResponse,
  MeetupResponse,
  MeetupSummaryResponse,
  MeetupWriteRequest,
} from '@/types/api/meetup';

export const adminMeetupApi = {
  /** 날짜 범위(최대 62일)의 벙, 취소된 벙 포함, 시작순. */
  list(from: string, to: string) {
    return adminFetch<MeetupSummaryResponse[]>(`/meetups?from=${from}&to=${to}`);
  },

  get(id: number) {
    return adminFetch<MeetupDetailResponse>(`/meetups/${id}`);
  },

  applications(id: number) {
    return adminFetch<MeetupApplicationAdminResponse[]>(`/meetups/${id}/applications`);
  },

  create(body: MeetupWriteRequest) {
    return adminFetch<MeetupResponse>('/meetups', { method: 'POST', body });
  },

  update(id: number, body: MeetupWriteRequest) {
    return adminFetch<MeetupResponse>(`/meetups/${id}`, { method: 'PUT', body });
  },

  cancel(id: number) {
    return adminFetch<MeetupResponse>(`/meetups/${id}/cancel`, { method: 'POST' });
  },

  copy(id: number, body: MeetupCopyRequest) {
    return adminFetch<MeetupResponse>(`/meetups/${id}/copy`, { method: 'POST', body });
  },

  /** 신청자를 내보낸다(파일 내보내기가 아니다). */
  remove(applicationId: number) {
    return adminFetch<void>(`/meetup-applications/${applicationId}/remove`, { method: 'POST' });
  },

  /** 늦은 취소 블랙리스트 기록. */
  recordLateCancel(applicationId: number) {
    return adminFetch<unknown>(`/meetup-applications/${applicationId}/penalties`, {
      method: 'POST',
    });
  },

  correct(attendanceId: number, result: AttendanceResult) {
    return adminFetch<AttendanceResponse>(`/attendances/${attendanceId}`, {
      method: 'PUT',
      body: { result },
    });
  },

  /** 전부 아니면 전무. */
  correctMany(meetupId: number, attendanceIds: number[], result: AttendanceResult) {
    return adminFetch<AttendanceResponse[]>(`/meetups/${meetupId}/attendances`, {
      method: 'PUT',
      body: { attendanceIds, result },
    });
  },
};
