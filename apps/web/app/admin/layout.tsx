'use client';

import type { ReactNode } from 'react';

import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';

/** 관리자 화면 전체(로그인 포함)에만 움직임 설정과 토스트를 건다. 공개 페이지가 motion을 불러오지 않게 루트에는 두지 않는다. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>{children}</ToastProvider>
    </MotionConfig>
  );
}
