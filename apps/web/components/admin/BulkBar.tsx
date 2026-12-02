'use client';

import type { ReactNode } from 'react';

import { AnimatePresence, motion, useIsPresent } from 'motion/react';

interface BulkBarProps {
  count: number;
  /** 문구의 단위. "2명 골랐어요". */
  unit?: string;
  /** 고른 줄에 할 작업 버튼. */
  children: ReactNode;
}

/** 표에서 줄을 고르면 본문 아래에서 올라오는 일괄 작업 막대. */
export function BulkBar({ count, unit = '명', children }: BulkBarProps) {
  return (
    <>
      {/* 막대와 함께 생기면 첫 선택을 놓치니, 알림 영역은 늘 두고 글만 바꾼다. */}
      <p aria-live="polite" className="sr-only">
        {count > 0 ? `${count}${unit} 골랐어요` : ''}
      </p>
      <AnimatePresence>
        {count > 0 && (
          <Bar key="bar" count={count} unit={unit}>
            {children}
          </Bar>
        )}
      </AnimatePresence>
    </>
  );
}

function Bar({ count, unit, children }: Required<BulkBarProps>) {
  // 나가는 동안에는 초점·클릭을 받지 않는다. ConfirmDialog도 이걸 보고 초점을 다른 곳으로 돌린다.
  const present = useIsPresent();
  return (
    <motion.div
      role="region"
      aria-label="고른 줄 작업"
      inert={!present}
      initial={{ opacity: 0, y: 32 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 32 }}
      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
      className="on-rail sticky bottom-4 z-20 mt-4 flex items-center gap-4 rounded-2xl border border-lift-edge bg-rail px-5 py-3 text-rail-text shadow-[0_12px_32px_-12px_var(--shadow-rail)]"
    >
      <p className="mr-auto font-semibold">
        <motion.span
          key={count}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="inline-block text-accent tabular-nums"
        >
          {count}
        </motion.span>
        {unit} 골랐어요
      </p>
      <div className="flex items-center gap-2">{children}</div>
    </motion.div>
  );
}
