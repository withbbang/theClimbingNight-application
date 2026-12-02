import type { ReactNode } from 'react';

import type { Metadata } from 'next';

import { AdminShell } from '@/components/admin/AdminShell';

export const metadata: Metadata = {
  title: '운영',
  robots: { index: false, follow: false },
};

/** 로그인 화면(`/admin/login`)은 이 묶음 밖이라 확인 없이 열린다. */
export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
