import type { Metadata } from 'next';

import { MemberTable } from '@/components/admin/members/MemberTable';

export const metadata: Metadata = { title: '회원' };

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string | string[] }>;
}) {
  const { role } = await searchParams;
  // 운영진 화면의 링크가 동호회원만 보이게 연다. 그 밖의 값은 무시한다.
  const initialRole = role === 'MEMBER' || role === 'ADMIN' ? role : null;
  // 같은 화면에서 주소의 role만 바뀌어도 표의 조건을 새로 잡도록 다시 마운트한다.
  return <MemberTable key={initialRole ?? 'all'} initialRole={initialRole} />;
}
