import type { Metadata } from 'next';

import { NoticeEditor } from '@/components/admin/notices/NoticeEditor';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '공지 수정' };

export default async function AdminNoticePage({ params }: PageProps<'/admin/notices/[id]'>) {
  const { id } = await params;
  return <NoticeEditor noticeId={parseId(id)} />;
}
