import type { Metadata } from 'next';

import { InquiryDetail } from '@/components/admin/inquiries/InquiryDetail';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '문의 답변' };

export default async function AdminInquiryPage({ params }: PageProps<'/admin/inquiries/[id]'>) {
  const { id } = await params;
  return <InquiryDetail inquiryId={parseId(id)} />;
}
