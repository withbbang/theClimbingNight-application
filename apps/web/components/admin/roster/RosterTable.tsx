'use client';

import { useState } from 'react';

import Link from 'next/link';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';

import { SectionError } from '@/components/admin/SectionError';
import { Segmented } from '@/components/admin/Segmented';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminRoster } from '@/hooks/use-admin-roster';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { RosterListParams } from '@/lib/admin-roster-api';
import type { RosterMemberResponse } from '@/types/api/roster';

import { NoteEditor } from './NoteEditor';

const SEARCH_DELAY_MS = 300;

const LINK_FILTERS: { value: boolean | null; label: string }[] = [
  { value: null, label: '전체' },
  { value: true, label: '연결됨' },
  { value: false, label: '안 됨' },
];

const COLUMNS: Column<RosterMemberResponse>[] = [
  {
    key: 'somoimNickname',
    header: '소모임 닉네임',
    cell: (roster) => <span className="font-semibold">{roster.somoimNickname}</span>,
  },
  { key: 'source', header: '출처', cell: (roster) => (roster.source === 'IMPORT' ? 'CSV' : '앱') },
  {
    key: 'linked',
    header: '앱 연결',
    cell: (roster) =>
      roster.userId === null ? <span className="text-muted">안 됨</span> : '연결됨',
  },
  { key: 'note', header: '메모', cell: (roster) => <NoteEditor roster={roster} /> },
  {
    key: 'penalties',
    header: '블랙리스트',
    cell: (roster) => (
      <Link
        href={`/admin/penalties/${roster.id}`}
        className="underline underline-offset-4 hover:text-muted"
      >
        블랙리스트
      </Link>
    ),
  },
];

/** 명부 표. 검색은 입력을 멈추고 300ms 뒤에, 조건이 바뀌면 첫 페이지로 간다. */
export function RosterTable() {
  const [search, setSearch] = useState('');
  const [params, setParams] = useState<RosterListParams>({ q: '', linked: null, page: 0 });
  const q = useDebouncedValue(search, SEARCH_DELAY_MS).trim();

  function update(change: Partial<RosterListParams>) {
    setParams((prev) => ({ ...prev, page: 0, ...change }));
  }

  // 검색어가 굳으면 렌더 중에 조건에 넣는다(effect로 맞추지 않는다).
  if (q !== params.q) {
    update({ q });
  }

  const query = useAdminRoster(params);

  return (
    <section aria-labelledby="roster-heading" className="flex flex-col gap-6">
      <h2 id="roster-heading" className="text-xl font-extrabold tracking-tight">
        명부 목록
        {query.data && (
          <>
            {' '}
            <span className="tabular-nums">{query.data.totalElements}</span>명
          </>
        )}
      </h2>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex min-w-56 flex-1 items-center">
          <MagnifyingGlassIcon aria-hidden size={18} className="absolute left-3 text-muted" />
          <input
            type="search"
            aria-label="소모임 닉네임 검색"
            placeholder="소모임 닉네임"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-10 w-full rounded-xl border border-border/40 bg-surface py-2 pr-3 pl-9 text-sm placeholder:text-muted"
          />
        </label>
        <Segmented
          label="앱 연결"
          options={LINK_FILTERS}
          value={params.linked}
          onChange={(linked) => update({ linked })}
        />
      </div>

      {query.isError && !query.data ? (
        <SectionError
          title="명부를 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="명부 목록"
            columns={COLUMNS}
            rows={query.data?.items}
            rowKey={(roster) => roster.id}
            empty="찾는 명부가 없어요 — 소모임 닉네임으로 찾거나 CSV로 올려 주세요."
          />
        </div>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination
          page={params.page}
          totalPages={query.data.totalPages}
          onChange={(page) => update({ page })}
        />
      )}
    </section>
  );
}
