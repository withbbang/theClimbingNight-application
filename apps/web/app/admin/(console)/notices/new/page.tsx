import type { Metadata } from 'next';

import { NoticeEditor } from '@/components/admin/notices/NoticeEditor';

export const metadata: Metadata = { title: '새 공지' };

export default function AdminNoticeNewPage() {
  return <NoticeEditor />;
}
