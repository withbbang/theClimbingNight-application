import type { Metadata } from 'next';

import { MemberTable } from '@/components/admin/members/MemberTable';

export const metadata: Metadata = { title: '회원' };

export default function AdminMembersPage() {
  return <MemberTable />;
}
