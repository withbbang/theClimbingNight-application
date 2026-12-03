import type { Metadata } from 'next';

import { InquiryTable } from '@/components/admin/inquiries/InquiryTable';

export const metadata: Metadata = { title: '문의' };

export default function AdminInquiriesPage() {
  return <InquiryTable />;
}
