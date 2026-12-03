import type { Metadata } from 'next';

import { SettingsForm } from '@/components/admin/settings/SettingsForm';

export const metadata: Metadata = { title: '앱 설정' };

export default function AdminSettingsPage() {
  return <SettingsForm />;
}
