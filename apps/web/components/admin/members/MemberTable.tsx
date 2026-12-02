'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import Link from 'next/link';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';

import { adminGhostButtonClass } from '@/components/admin/styles';
import { DataTable, type Column, type SortState } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminMembers } from '@/hooks/use-admin-members';
import { errorMessage } from '@/lib/error-message';
import { formatDate } from '@/lib/kst';
import type { MemberListParams } from '@/lib/admin-member-api';
import type { MemberPeriod, MemberResponse } from '@/types/api/member';

import { MemberBulkActions } from './MemberBulkActions';

const SEARCH_DELAY_MS = 300;
const DEFAULT_SORT: SortState = { key: 'nickname', dir: 'asc' };

const PERIODS: { value: MemberPeriod; label: string }[] = [
  { value: 'MONTH', label: '이번 달' },
  { value: 'QUARTER', label: '분기' },
  { value: 'YEAR', label: '올해' },
  { value: 'ALL', label: '전체' },
];

const ROLES: { value: MemberListParams['role']; label: string }[] = [
  { value: null, label: '전체' },
  { value: 'MEMBER', label: '동호회원' },
  { value: 'ADMIN', label: '운영진' },
];

export const ROLE_LABEL: Record<MemberResponse['role'], string> = {
  ADMIN: '운영진',
  MEMBER: '동호회원',
  USER: '일반회원',
};

function Attendance({ attendance }: { attendance: MemberResponse['attendance'] }) {
  if (attendance.rate === null) {
    return <span className="text-muted">—</span>;
  }
  return (
    <>
      <span className="font-semibold">{attendance.rate.toFixed(1)}%</span>{' '}
      <span className="text-muted">
        {attendance.attended}/{attendance.total}
      </span>
    </>
  );
}

function Penalties({ member }: { member: MemberResponse }) {
  const { total, recent } = member.penalties;
  const content = (
    <>
      {total}
      <span className="text-muted"> / </span>
      {recent > 0 ? (
        <span className="hold inline-grid min-w-6 place-items-center bg-danger px-1.5 font-bold text-on-danger">
          {recent}
        </span>
      ) : (
        recent
      )}
    </>
  );
  if (member.rosterMemberId === null) {
    return content;
  }
  return (
    <Link
      href={`/admin/penalties/${member.rosterMemberId}`}
      aria-label={`블랙리스트 전체 ${total}건, 최근 3개월 ${recent}건`}
      className="-mx-1.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 underline-offset-4 hover:underline"
    >
      {content}
    </Link>
  );
}

const COLUMNS: Column<MemberResponse>[] = [
  {
    key: 'nickname',
    header: '앱 닉네임',
    sortKey: 'nickname',
    cell: (member) => <span className="font-semibold">{member.nickname}</span>,
  },
  {
    key: 'somoim',
    header: '소모임 닉네임',
    cell: (member) => member.somoimNickname ?? <span className="text-muted">명부 없음</span>,
  },
  {
    key: 'role',
    header: '등급',
    cell: (member) =>
      member.role === 'ADMIN' ? (
        <span className="hold inline-block bg-rail px-2 py-0.5 text-xs font-semibold text-rail-text">
          {ROLE_LABEL[member.role]}
        </span>
      ) : (
        ROLE_LABEL[member.role]
      ),
  },
  {
    key: 'attendance',
    header: '참석률',
    sortKey: 'attendanceRate',
    numeric: true,
    cell: (member) => <Attendance attendance={member.attendance} />,
  },
  {
    key: 'penalties',
    header: '블랙리스트',
    sortKey: 'penaltyTotal',
    numeric: true,
    cell: (member) => <Penalties member={member} />,
  },
  {
    key: 'joinedAt',
    header: '가입',
    sortKey: 'joinedAt',
    numeric: true,
    cell: (member) => formatDate(member.joinedAt),
  },
];

interface SegmentedProps<V> {
  label: string;
  options: { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}

/** 하나만 고르는 버튼 묶음. 고른 것은 aria-pressed. */
function Segmented<V>({ label, options, value, onChange }: SegmentedProps<V>) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-surface p-1">
      {options.map((option) => {
        const pressed = option.value === value;
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={pressed}
            onClick={() => {
              if (!pressed) {
                onChange(option.value);
              }
            }}
            className={`press min-h-8 rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${
              pressed ? 'bg-rail text-rail-text' : 'text-muted hover:text-text'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function TableError({ error, onRetry }: { error: unknown; onRetry: () => void }): ReactNode {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
      <p className="font-semibold">회원 목록을 불러오지 못했어요</p>
      <p className="text-sm text-muted">{errorMessage(error)}</p>
      <button type="button" className={adminGhostButtonClass} onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}

/**
 * 회원 큰 표. 검색·등급·기간·정렬·페이지를 바꾸면 첫 페이지로 가고 고른 줄을 비운다
 * (보이지 않는 줄을 바꾸는 일이 없게).
 */
export function MemberTable({ initialRole = null }: { initialRole?: MemberListParams['role'] }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [search, setSearch] = useState('');
  const [params, setParams] = useState<MemberListParams>({
    q: '',
    role: initialRole,
    period: 'QUARTER',
    sort: DEFAULT_SORT,
    page: 0,
  });
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedSearch = useRef('');

  useEffect(
    () => () => {
      if (searchTimer.current) {
        clearTimeout(searchTimer.current);
      }
    },
    [],
  );

  const query = useAdminMembers(params);
  const rows = query.data?.items;

  function update(change: Partial<MemberListParams>) {
    setParams((prev) => ({ ...prev, page: 0, ...change }));
    setSelected(new Set());
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }
    searchTimer.current = setTimeout(() => {
      const q = value.trim();
      // 앞뒤 공백만 바꿨으면 같은 조건이니 페이지와 고른 줄을 그대로 둔다.
      if (q === appliedSearch.current) {
        return;
      }
      appliedSearch.current = q;
      update({ q });
    }, SEARCH_DELAY_MS);
  }

  const selectedMembers = rows?.filter((member) => selected.has(member.userId)) ?? [];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl font-extrabold tracking-tight focus:outline-none"
      >
        회원
        {query.data && (
          <>
            {' '}
            <span className="tabular-nums">{query.data.totalElements}</span>명
          </>
        )}
      </h1>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex min-w-56 flex-1 items-center">
          <MagnifyingGlassIcon aria-hidden size={18} className="absolute left-3 text-muted" />
          <input
            type="search"
            aria-label="닉네임 검색"
            placeholder="앱 닉네임 또는 소모임 닉네임"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            className="min-h-10 w-full rounded-xl border border-border/40 bg-surface py-2 pr-3 pl-9 text-sm placeholder:text-muted"
          />
        </label>
        <Segmented
          label="등급"
          options={ROLES}
          value={params.role}
          onChange={(role) => update({ role })}
        />
        <Segmented
          label="기간"
          options={PERIODS}
          value={params.period}
          onChange={(period) => update({ period })}
        />
      </div>

      {query.isError && !query.data ? (
        <TableError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="회원 목록"
            columns={COLUMNS}
            rows={rows}
            rowKey={(member) => member.userId}
            sort={params.sort}
            onSortChange={(sort) => update({ sort })}
            selected={selected}
            onSelectedChange={setSelected}
            empty="찾는 회원이 없어요 — 앱 닉네임이나 소모임 닉네임으로 찾을 수 있어요."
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

      <MemberBulkActions
        selected={selectedMembers}
        onDone={() => setSelected(new Set())}
        returnFocus={() => headingRef.current}
      />
    </div>
  );
}
