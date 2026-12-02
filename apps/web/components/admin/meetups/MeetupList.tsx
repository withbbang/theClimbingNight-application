'use client';

import { useRef, useState } from 'react';

import Link from 'next/link';

import { SectionError } from '@/components/admin/SectionError';
import { adminButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAdminMeetups } from '@/hooks/use-admin-meetups';
import { addMonths, currentMonthKst, formatDateTime } from '@/lib/kst';
import { meetupStage, STAGE_LABEL } from '@/lib/meetup-stage';
import type { MeetupSummaryResponse } from '@/types/api/meetup';

function people({ confirmedCount, capacity, waitlistCount }: MeetupSummaryResponse) {
  const confirmed = capacity === null ? `${confirmedCount}명` : `${confirmedCount}/${capacity}`;
  return waitlistCount > 0 ? `${confirmed} · 대기 ${waitlistCount}` : confirmed;
}

function stageBadge(meetup: MeetupSummaryResponse, now: number) {
  const stage = meetupStage(meetup, now);
  if (stage === 'UPCOMING') {
    return null;
  }
  const label = stage === 'CANCELED' ? '취소됨' : STAGE_LABEL[stage];
  return (
    <span className="hold inline-block border border-border/40 px-2 py-0.5 text-xs font-semibold">
      {label}
    </span>
  );
}

/**
 * 한 달의 벙 표. 달은 서울 기준이고 `now`는 테스트가 고정한다.
 * 서버 정렬이 없으니 정렬 머리글을 두지 않는다(시작순으로 온다).
 */
export function MeetupList({ now }: { now?: Date }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [thisMonth] = useState(() => currentMonthKst(now));
  const [month, setMonth] = useState(thisMonth);
  const query = useAdminMeetups(month);
  const nowMs = (now ?? new Date()).getTime();

  const baseColumns: Column<MeetupSummaryResponse>[] = [
    {
      key: 'startsAt',
      header: '일시',
      numeric: true,
      cell: (meetup) => formatDateTime(meetup.startsAt),
    },
    {
      key: 'title',
      header: '제목',
      cell: (meetup) => (
        <Link
          href={`/admin/meetups/${meetup.id}`}
          className="font-semibold underline-offset-4 hover:underline"
        >
          {meetup.title}
        </Link>
      ),
    },
    {
      key: 'place',
      header: '장소',
      cell: (meetup) => meetup.placeName ?? <span className="text-muted">—</span>,
    },
    { key: 'people', header: '인원', numeric: true, cell: people },
    { key: 'stage', header: '상태', cell: (meetup) => stageBadge(meetup, nowMs) },
  ];
  const columns: Column<MeetupSummaryResponse>[] = baseColumns.map((column) => ({
    ...column,
    // 취소된 벙은 흐리게 보인다(상태 칸은 그대로 읽히게 둔다).
    cell: (meetup: MeetupSummaryResponse) =>
      meetup.status === 'CANCELED' && column.key !== 'stage' ? (
        <span className="opacity-60">{column.cell(meetup)}</span>
      ) : (
        column.cell(meetup)
      ),
  }));

  const [year, monthNumber] = month.split('-').map(Number);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight focus:outline-none"
        >
          벙 {year}년 {monthNumber}월
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={adminGhostButtonClass}
            onClick={() => setMonth(addMonths(month, -1))}
          >
            이전 달
          </button>
          <button
            type="button"
            className={adminGhostButtonClass}
            onClick={() => setMonth(thisMonth)}
          >
            이번 달
          </button>
          <button
            type="button"
            className={adminGhostButtonClass}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            다음 달
          </button>
          <Link href="/admin/meetups/new" className={adminButtonClass}>
            새 벙
          </Link>
        </div>
      </div>

      {query.isError && !query.data ? (
        <SectionError
          title="벙 목록을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="벙 목록"
            columns={columns}
            rows={query.data}
            rowKey={(meetup) => meetup.id}
            empty="이 달에 연 벙이 없어요 — 새 벙을 열어 보세요."
          />
        </div>
      )}
    </div>
  );
}
