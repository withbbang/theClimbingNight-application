'use client';

import { useState, type ReactNode } from 'react';

import Link from 'next/link';

import { adminGhostButtonClass } from '@/components/admin/styles';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminPenalties } from '@/hooks/use-admin-penalties';
import { errorMessage } from '@/lib/error-message';
import type { PenaltySummaryResponse } from '@/types/api/penalty';

const COLUMNS: Column<PenaltySummaryResponse>[] = [
  {
    key: 'somoimNickname',
    header: '소모임 닉네임',
    cell: (summary) => (
      <Link
        href={`/admin/penalties/${summary.rosterMemberId}`}
        className="font-semibold underline underline-offset-4 hover:text-muted"
      >
        {summary.somoimNickname}
      </Link>
    ),
  },
  { key: 'total', header: '전체', numeric: true, cell: (summary) => summary.totalCount },
  {
    key: 'recent',
    header: '최근 3개월',
    numeric: true,
    cell: (summary) =>
      summary.recentCount > 0 ? (
        <span className="hold inline-grid min-w-6 place-items-center bg-danger px-1.5 font-bold text-on-danger">
          {summary.recentCount}
        </span>
      ) : (
        summary.recentCount
      ),
  },
];

function ListError({ error, onRetry }: { error: unknown; onRetry: () => void }): ReactNode {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
      <p className="font-semibold">블랙리스트를 불러오지 못했어요</p>
      <p className="text-sm text-muted">{errorMessage(error)}</p>
      <button type="button" className={adminGhostButtonClass} onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}

/** 활성 블랙리스트 기록이 있는 사람 목록. 줄을 열면 그 사람의 기록 화면으로 간다. */
export function PenaltyList() {
  const [page, setPage] = useState(0);
  const query = useAdminPenalties(page);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <h1 className="text-2xl font-extrabold tracking-tight">
        블랙리스트
        {query.data && (
          <>
            {' '}
            <span className="tabular-nums">{query.data.totalElements}</span>명
          </>
        )}
      </h1>

      {query.isError && !query.data ? (
        <ListError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="블랙리스트 목록"
            columns={COLUMNS}
            rows={query.data?.items}
            rowKey={(summary) => summary.rosterMemberId}
            empty="기록이 있는 사람이 없어요 — 늦은 취소를 기록하거나 노쇼로 바꾸면 여기에 보여요."
          />
        </div>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination page={page} totalPages={query.data.totalPages} onChange={setPage} />
      )}
    </div>
  );
}
