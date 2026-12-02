import { adminFetch } from '@/lib/api';
import type { PageResponse } from '@/types/api/common';
import type { RosterImportResponse, RosterMemberResponse } from '@/types/api/roster';

export const ROSTER_PAGE_SIZE = 50;

export interface RosterListParams {
  q: string;
  /** null이면 전체, true면 연결된 명부, false면 연결 안 된 명부. */
  linked: boolean | null;
  /** 0부터 센다. */
  page: number;
}

export const adminRosterApi = {
  search({ q, linked, page }: RosterListParams) {
    const params = new URLSearchParams({ q, page: String(page), size: String(ROSTER_PAGE_SIZE) });
    if (linked !== null) {
      params.set('linked', String(linked));
    }
    return adminFetch<PageResponse<RosterMemberResponse>>(`/roster-members?${params.toString()}`);
  },

  /** 빈 메모는 null로 보내 지운다. */
  updateNote(id: number, note: string | null) {
    return adminFetch<RosterMemberResponse>(`/roster-members/${id}`, {
      method: 'PATCH',
      body: { note },
    });
  },

  /** multipart 필드 이름은 file. Content-Type은 브라우저가 경계값과 함께 정한다. */
  importCsv(file: File) {
    const form = new FormData();
    form.append('file', file);
    return adminFetch<RosterImportResponse>('/roster-members/import', { method: 'POST', form });
  },
};
