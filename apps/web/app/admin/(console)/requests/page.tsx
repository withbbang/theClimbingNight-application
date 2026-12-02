import type { Metadata } from 'next';

import { RequestTable } from '@/components/admin/requests/RequestTable';

export const metadata: Metadata = { title: '승인 대기' };

export default function AdminRequestsPage() {
  return <RequestTable />;
}
