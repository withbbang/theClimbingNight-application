import type { Metadata } from 'next';

import { PenaltyList } from '@/components/admin/penalties/PenaltyList';

export const metadata: Metadata = { title: '블랙리스트' };

export default function AdminPenaltiesPage() {
  return <PenaltyList />;
}
