'use client';

import { useEffect, useRef, useState } from 'react';

import Link from 'next/link';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';

import { adminGhostButtonClass } from '@/components/admin/styles';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminRoster } from '@/hooks/use-admin-roster';
import type { RosterListParams } from '@/lib/admin-roster-api';
import { errorMessage } from '@/lib/error-message';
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applied = useRef('');

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const query = useAdminRoster(params);

  function update(change: Partial<RosterListParams>) {
    setParams((prev) => ({ ...prev, page: 0, ...change }));
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      const q = value.trim();
      if (q === applied.current) {
        return;
      }
      applied.current = q;
      update({ q });
    }, SEARCH_DELAY_MS);
  }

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
            onChange={(event) => onSearchChange(event.target.value)}
            className="min-h-10 w-full rounded-xl border border-border/40 bg-surface py-2 pr-3 pl-9 text-sm placeholder:text-muted"
          />
        </label>
        <div role="group" aria-label="앱 연결" className="flex rounded-xl bg-surface p-1">
          {LINK_FILTERS.map((filter) => {
            const pressed = filter.value === params.linked;
            return (
              <button
                key={filter.label}
                type="button"
                aria-pressed={pressed}
                onClick={() => {
                  if (!pressed) {
                    update({ linked: filter.value });
                  }
                }}
                className={`press min-h-8 rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${
                  pressed ? 'bg-rail text-rail-text' : 'text-muted hover:text-text'
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </div>

      {query.isError && !query.data ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
          <p className="font-semibold">명부를 불러오지 못했어요</p>
          <p className="text-sm text-muted">{errorMessage(query.error)}</p>
          <button
            type="button"
            className={adminGhostButtonClass}
            onClick={() => void query.refetch()}
          >
            다시 시도
          </button>
        </div>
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
