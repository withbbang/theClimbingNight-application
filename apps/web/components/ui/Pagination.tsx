'use client';

import { adminGhostButtonClass } from '@/components/admin/styles';

interface PaginationProps {
  /** 0부터 센다. */
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}

export function Pagination({ page, totalPages, onChange }: PaginationProps) {
  const total = Math.max(totalPages, 1);
  return (
    <nav aria-label="페이지" className="flex items-center justify-end gap-3">
      <button
        type="button"
        className={adminGhostButtonClass}
        disabled={page <= 0}
        onClick={() => onChange(page - 1)}
      >
        이전
      </button>
      <span className="min-w-16 text-center text-sm text-muted tabular-nums">
        {page + 1} / {total}
      </span>
      <button
        type="button"
        className={adminGhostButtonClass}
        disabled={page >= total - 1}
        onClick={() => onChange(page + 1)}
      >
        다음
      </button>
    </nav>
  );
}
