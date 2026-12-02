'use client';

import { useRef, useState } from 'react';

import Link from 'next/link';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';

import { SectionError } from '@/components/admin/SectionError';
import { Segmented } from '@/components/admin/Segmented';
import { DataTable, type Column, type SortState } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminMembers } from '@/hooks/use-admin-members';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatDate } from '@/lib/kst';
import { ROLE_LABEL } from '@/lib/member-labels';
import type { MemberListParams } from '@/lib/admin-member-api';
import type { MemberPeriod, MemberResponse } from '@/types/api/member';

import { MemberBulkActions } from './MemberBulkActions';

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
        <span className="hold inline-block border border-lift-edge bg-rail px-2 py-0.5 text-xs font-semibold text-rail-text">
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
    sortLabel: '전체',
    extraSort: { sortKey: 'penaltyRecent', label: '최근' },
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
  // 앞뒤 공백만 바꿨으면 같은 조건이니 페이지와 고른 줄을 그대로 둔다.
  const q = useDebouncedValue(search).trim();

  function update(change: Partial<MemberListParams>) {
    setParams((prev) => ({ ...prev, page: 0, ...change }));
    setSelected(new Set());
  }

  // 검색어가 굳으면 렌더 중에 조건에 넣는다(effect로 맞추지 않는다).
  if (q !== params.q) {
    update({ q });
  }

  const query = useAdminMembers(params);
  const rows = query.data?.items;

  // 자격 해제 등으로 마지막 페이지가 비면 앞 페이지로 간다.
  if (query.data && !query.isPlaceholderData && query.data.items.length === 0 && params.page > 0) {
    setParams((prev) => ({ ...prev, page: prev.page - 1 }));
  }

  // 조건을 바꾼 뒤 새 목록이 오기 전(이전 목록)에는 고르기와 일괄 막대를 끈다.
  const selectedMembers = query.isPlaceholderData
    ? []
    : (rows?.filter((member) => selected.has(member.userId)) ?? []);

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
            onChange={(event) => setSearch(event.target.value)}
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
        <SectionError
          title="회원 목록을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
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
            selectionDisabled={query.isPlaceholderData}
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
