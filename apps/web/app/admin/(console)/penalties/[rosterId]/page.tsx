import type { Metadata } from 'next';

import { PenaltyDetail } from '@/components/admin/penalties/PenaltyDetail';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '블랙리스트 기록' };

export default async function AdminPenaltyDetailPage({
  params,
}: PageProps<'/admin/penalties/[rosterId]'>) {
  const { rosterId } = await params;
  return <PenaltyDetail rosterId={parseId(rosterId)} />;
}
