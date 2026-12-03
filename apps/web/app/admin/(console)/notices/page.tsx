import type { Metadata } from 'next';

import { NoticeTable } from '@/components/admin/notices/NoticeTable';

export const metadata: Metadata = { title: '공지' };

export default function AdminNoticesPage() {
  return <NoticeTable />;
}
