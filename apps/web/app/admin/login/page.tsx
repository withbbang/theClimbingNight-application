import { Suspense } from 'react';

import type { Metadata } from 'next';

import { LoginForm } from '@/components/admin/LoginForm';

export const metadata: Metadata = {
  title: '운영진 로그인',
  robots: { index: false },
};

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
