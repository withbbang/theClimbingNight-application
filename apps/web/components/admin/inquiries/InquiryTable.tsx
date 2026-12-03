'use client';

import { useState } from 'react';

import Link from 'next/link';

import { SectionError } from '@/components/admin/SectionError';
import { Segmented } from '@/components/admin/Segmented';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminInquiries } from '@/hooks/use-admin-inquiries';
import type { InquiryStatus } from '@/lib/admin-inquiry-api';
import { formatDateTime } from '@/lib/kst';
import type { InquiryAdminResponse } from '@/types/api/inquiry';

const STATUSES: { value: InquiryStatus; label: string }[] = [
  { value: 'OPEN', label: '답변 대기' },
  { value: 'ANSWERED', label: '답변 완료' },
];

const EMPTY: Record<InquiryStatus, string> = {
  OPEN: '답할 문의가 없어요',
  ANSWERED: '답한 문의가 없어요',
};

const columns: Column<InquiryAdminResponse>[] = [
  {
    key: 'title',
    header: '제목',
    cell: (inquiry) => (
      <Link
        href={`/admin/inquiries/${inquiry.id}`}
        className="font-semibold underline-offset-4 hover:underline"
      >
        {inquiry.title}
      </Link>
    ),
  },
  {
    key: 'nickname',
    header: '문의한 사람',
    cell: (inquiry) => inquiry.nickname ?? '탈퇴한 회원',
  },
  {
    key: 'createdAt',
    header: '받은 시각',
    numeric: true,
    cell: (inquiry) => (
      <span className="whitespace-nowrap">{formatDateTime(inquiry.createdAt)}</span>
    ),
  },
];

/** 문의 표. 서버 정렬이 없으니 정렬 머리글을 두지 않는다. */
export function InquiryTable() {
  const [status, setStatus] = useState<InquiryStatus>('OPEN');
  const [page, setPage] = useState(0);
  const query = useAdminInquiries(status, page);

  // 다른 운영진이 먼저 답해 이 페이지가 비면 앞 페이지로 간다.
  if (query.data && !query.isPlaceholderData && query.data.items.length === 0 && page > 0) {
    setPage(page - 1);
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 tabIndex={-1} className="text-2xl font-extrabold tracking-tight focus:outline-none">
          문의
        </h1>
        <Segmented
          label="문의 상태"
          options={STATUSES}
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(0);
          }}
        />
      </div>

      {query.isError && !query.data ? (
        <SectionError
          title="문의 목록을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="문의 목록"
            columns={columns}
            rows={query.data?.items}
            rowKey={(inquiry) => inquiry.id}
            empty={EMPTY[status]}
          />
        </div>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination page={page} totalPages={query.data.totalPages} onChange={setPage} />
      )}
    </div>
  );
}
