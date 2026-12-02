import type { Metadata } from 'next';

import { AdminsPage } from '@/components/admin/admins/AdminsPage';

export const metadata: Metadata = { title: '운영진' };

export default function AdminAdminsPage() {
  return <AdminsPage />;
}
