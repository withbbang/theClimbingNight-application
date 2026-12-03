import { useQuery } from '@tanstack/react-query';

import { appSettingApi } from '@/lib/app-setting-api';

export const PUBLIC_APP_SETTINGS_KEY = ['app-settings'] as const;

export function useAppSettings() {
  return useQuery({ queryKey: PUBLIC_APP_SETTINGS_KEY, queryFn: appSettingApi.get });
}
