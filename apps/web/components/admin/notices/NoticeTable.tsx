'use client';

import { useEffect, useRef, useState } from 'react';

import Link from 'next/link';

import { SectionError } from '@/components/admin/SectionError';
import { adminButtonClass } from '@/components/admin/styles';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminNotices } from '@/hooks/use-admin-notices';
import { formatDateTime } from '@/lib/kst';
import type { NoticeSummaryResponse } from '@/types/api/notice';

const columns: Column<NoticeSummaryResponse>[] = [
  {
    key: 'title',
    header: '제목',
    cell: (notice) => (
      <span className="flex flex-wrap items-center gap-2">
        {notice.pinned && (
          <span className="hold inline-block border border-border/40 px-2 py-0.5 text-xs font-semibold">
            고정
          </span>
        )}
        <Link
          href={`/admin/notices/${notice.id}`}
          className="font-semibold underline-offset-4 hover:underline"
        >
          {notice.title}
        </Link>
      </span>
    ),
  },
  {
    key: 'publishedAt',
    header: '게시',
    numeric: true,
    cell: (notice) => (
      <span className="whitespace-nowrap">{formatDateTime(notice.publishedAt)}</span>
    ),
  },
];

/** 공지 표. 서버 정렬이 없으니(고정 먼저, 최신순) 정렬 머리글을 두지 않는다. */
export function NoticeTable() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(0);
  const query = useAdminNotices(page);

  // 공지를 지우고 이 화면으로 돌아오면 초점이 body에 남는다. 그때만 제목으로 옮긴다(레일 이동은 초점이 레일에 있어 그대로).
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement === null) {
      headingRef.current?.focus();
    }
  }, []);

  // 마지막 줄을 지워 이 페이지가 비면 앞 페이지로 간다.
  if (query.data && !query.isPlaceholderData && query.data.items.length === 0 && page > 0) {
    setPage(page - 1);
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight focus:outline-none"
        >
          공지
        </h1>
        <Link href="/admin/notices/new" className={adminButtonClass}>
          새 공지
        </Link>
      </div>

      {query.isError && !query.data ? (
        <SectionError
          title="공지 목록을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="공지 목록"
            columns={columns}
            rows={query.data?.items}
            rowKey={(notice) => notice.id}
            empty="아직 공지가 없어요 — 새 공지를 올리면 앱 홈에 보여요."
          />
        </div>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination page={page} totalPages={query.data.totalPages} onChange={setPage} />
      )}
    </div>
  );
}
