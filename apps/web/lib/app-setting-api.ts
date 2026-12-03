import { adminFetch, apiFetch } from '@/lib/api';
import type { AppSettingsResponse, AppSettingsUpdateRequest } from '@/types/api/app-setting';

export const appSettingApi = {
  get() {
    return apiFetch<AppSettingsResponse>('/app-settings');
  },
  /** 공개 조회지만 관리자 화면은 한 경로(`adminFetch`)로 읽는다. */
  getAdmin() {
    return adminFetch<AppSettingsResponse>('/app-settings');
  },
  update(body: AppSettingsUpdateRequest) {
    return adminFetch<AppSettingsResponse>('/app-settings', { method: 'PUT', body });
  },
};
