import type { Metadata } from 'next';

import { ReportList } from '@/components/admin/reports/ReportList';

export const metadata: Metadata = { title: '신고' };

export default function AdminReportsPage() {
  return <ReportList />;
}
