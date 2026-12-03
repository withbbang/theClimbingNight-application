'use client';

import { useState } from 'react';

import { useIsMutating } from '@tanstack/react-query';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import {
  ATTENDANCE_LABEL,
  AttendanceBulkActions,
  bulkAttendanceKey,
} from '@/components/admin/meetups/AttendanceBulkActions';
import { SectionError } from '@/components/admin/SectionError';
import { Segmented } from '@/components/admin/Segmented';
import { adminDangerButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAdminMeetupApplications, useMeetupWrite } from '@/hooks/use-admin-meetup';
import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { errorMessage } from '@/lib/error-message';
import { formatDateTime } from '@/lib/kst';
import type { MeetupStage } from '@/lib/meetup-stage';
import type { AttendanceResult } from '@/types/api/attendance';
import type { MeetupApplicationAdminResponse, MeetupApplicationStatus } from '@/types/api/meetup';

type Row = MeetupApplicationAdminResponse;

type RowAction =
  | { type: 'remove' }
  | { type: 'penalize' }
  | { type: 'correct'; attendanceId: number; result: AttendanceResult };

const GROUPS: { label: string; statuses: MeetupApplicationStatus[] }[] = [
  { label: '확정', statuses: ['CONFIRMED'] },
  { label: '대기', statuses: ['WAITLISTED'] },
  { label: '취소·내보냄', statuses: ['CANCELED', 'REMOVED'] },
];

const RESULTS = (['ATTENDED', 'EXCUSED', 'NO_SHOW'] as const).map((value) => ({
  value,
  label: ATTENDANCE_LABEL[value],
}));

const smallButton = 'min-h-8 px-3';

function confirmCopy(row: Row, action: RowAction) {
  const name = row.somoimNickname;
  switch (action.type) {
    case 'remove':
      return {
        title: '내보낼까요?',
        description: `${name} — 내보내면 이 벙에 다시 신청할 수 없어요.`,
        confirmLabel: '내보내기 확정',
      };
    case 'penalize':
      return {
        title: '블랙리스트에 기록할까요?',
        description: `${name} — 늦은 취소로 블랙리스트에 1회 기록돼요.`,
        confirmLabel: '기록 확정',
      };
    case 'correct':
      return {
        title: '노쇼로 바꿀까요?',
        description: `${name} — 블랙리스트에 1회 기록돼요.`,
        confirmLabel: '노쇼 확정',
      };
  }
}

function request(row: Row, action: RowAction): Promise<unknown> {
  switch (action.type) {
    case 'remove':
      return adminMeetupApi.remove(row.id);
    case 'penalize':
      return adminMeetupApi.recordLateCancel(row.id);
    case 'correct':
      return adminMeetupApi.correct(action.attendanceId, action.result);
  }
}

interface ApplicationTableProps {
  meetupId: number;
  stage: MeetupStage;
  /** 연 버튼이 사라졌을 때(내보낸 줄 등) 초점을 받을 요소(벙 제목). */
  returnFocus: () => HTMLElement | null;
}

/**
 * 신청자를 확정·대기·취소·내보냄으로 묶어 보인다. 묶음 안의 순서는 서버가 정한 그대로다.
 * 줄마다 요청은 하나씩, 서로 다른 줄은 동시에 보낸다(앱 `useApplicationActions`와 같은 규칙).
 * 참석 기록이 있는 확정자만 골라 한꺼번에 바꿀 수 있다.
 */
export function ApplicationTable({ meetupId, stage, returnFocus }: ApplicationTableProps) {
  const query = useAdminMeetupApplications(meetupId);
  // 일괄 처리가 끝나기 전에 줄 하나를 바꾸면 서로 덮어쓴다.
  const bulkPending = useIsMutating({ mutationKey: bulkAttendanceKey(meetupId) }) > 0;
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  // 보내는 중인 줄과 그 동작. 이 줄의 버튼만 막는다.
  const [pending, setPending] = useState<ReadonlyMap<number, RowAction>>(() => new Map());
  // 닫히는 동안에도 문구가 비지 않게 물은 내용은 두고 열림(묻는 줄 id)만 끈다.
  const [asking, setAsking] = useState<{ row: Row; action: RowAction } | null>(null);
  const [openFor, setOpenFor] = useState<number | null>(null);

  const write = useMeetupWrite(
    meetupId,
    ({ row, action }: { row: Row; action: RowAction }) => request(row, action),
    // 앱 신청자 화면(`app/admin/meetups/[id]/applications.tsx`)처럼 누구의 일인지 붙인다.
    { errorMessage: (error, { row }) => `${row.somoimNickname}: ${errorMessage(error)}` },
  );

  function ask(row: Row, action: RowAction) {
    setAsking({ row, action });
    setOpenFor(row.id);
  }

  function run(row: Row, action: RowAction) {
    if (pending.has(row.id)) {
      return;
    }
    setPending((old) => new Map(old).set(row.id, action));
    write
      .mutateAsync({ row, action })
      // 실패 알림은 useAdminMutation이 띄운다.
      .catch(() => undefined)
      .finally(() => {
        setPending((old) => {
          const next = new Map(old);
          next.delete(row.id);
          return next;
        });
        // 다시 받은 뒤 닫는다. 그 사이 다른 줄의 확인을 열었으면 그대로 둔다.
        setOpenFor((old) => (old === row.id ? null : old));
      });
  }

  if (query.isError && !query.data) {
    return (
      <SectionError
        title="신청자를 불러오지 못했어요"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const rowButtons = (row: Row) => {
    const busy = pending.has(row.id);
    const active = row.status === 'CONFIRMED' || row.status === 'WAITLISTED';
    const askFor = (action: RowAction) => {
      if (!busy) {
        ask(row, action);
      }
    };
    const canPenalize = row.lateCancel && !row.lateCancelPenalized && stage !== 'CANCELED';
    const canRemove = active && stage === 'UPCOMING';
    if (!canPenalize && !canRemove) {
      return null;
    }
    return (
      <div className="flex flex-wrap justify-end gap-2">
        {canPenalize && (
          <button
            type="button"
            className={`${adminGhostButtonClass} ${smallButton}`}
            aria-disabled={busy || undefined}
            aria-label={`${row.somoimNickname} 블랙리스트에 기록`}
            onClick={() => askFor({ type: 'penalize' })}
          >
            블랙리스트에 기록
          </button>
        )}
        {canRemove && (
          <button
            type="button"
            className={`${adminDangerButtonClass} ${smallButton}`}
            aria-disabled={busy || undefined}
            aria-label={`${row.somoimNickname} 내보내기`}
            onClick={() => askFor({ type: 'remove' })}
          >
            내보내기
          </button>
        )}
      </div>
    );
  };

  const attendanceCell = (row: Row) => {
    const { attendanceId, attendanceResult } = row;
    if (attendanceId !== null && attendanceResult !== null) {
      const sending = pending.get(row.id);
      const busy = sending !== undefined || bulkPending;
      return (
        <Segmented
          label={`${row.somoimNickname} 참석 결과`}
          options={RESULTS}
          value={sending?.type === 'correct' ? sending.result : attendanceResult}
          disabled={busy}
          onChange={(result) => {
            const action: RowAction = { type: 'correct', attendanceId, result };
            // 노쇼는 블랙리스트가 되므로 한 번 더 묻는다.
            if (result === 'NO_SHOW') {
              ask(row, action);
            } else {
              run(row, action);
            }
          }}
        />
      );
    }
    if (stage === 'ENDED' && row.status === 'CONFIRMED') {
      return <span className="text-muted">참석 기록을 준비하고 있어요</span>;
    }
    return null;
  };

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: '신청자',
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-semibold">{row.somoimNickname}</span>
          {row.penaltyTotal > 0 && (
            <Link
              href={`/admin/penalties/${row.rosterMemberId}`}
              className="text-xs text-muted underline-offset-4 hover:underline"
            >
              블랙리스트 {row.penaltyTotal}회 (최근 3개월 {row.penaltyRecent}회)
            </Link>
          )}
        </div>
      ),
    },
    {
      key: 'state',
      header: '상태',
      cell: (row) => {
        const active = row.status === 'CONFIRMED' || row.status === 'WAITLISTED';
        return (
          <div className="flex flex-col gap-0.5">
            {row.status === 'REMOVED' && <span className="text-muted">내보냄</span>}
            {row.canceledAt && !active && (
              <span className="text-xs text-muted tabular-nums">
                {formatDateTime(row.canceledAt)}
              </span>
            )}
            {row.lateCancel && <span className="font-semibold text-danger">늦은 취소</span>}
            {row.cancelReason && (
              <span className="whitespace-pre-wrap">사유: {row.cancelReason}</span>
            )}
            {row.lateCancelPenalized && (
              <span className="text-xs text-muted">블랙리스트에 기록했어요</span>
            )}
          </div>
        );
      },
    },
    { key: 'attendance', header: '참석', cell: attendanceCell },
    { key: 'actions', header: '작업', cell: rowButtons },
  ];

  const rows = query.data;
  const copy = asking ? confirmCopy(asking.row, asking.action) : null;
  const confirmed = rows?.filter((row) => row.status === 'CONFIRMED') ?? [];
  const selectedRows = confirmed.filter((row) => selected.has(row.id) && row.attendanceId !== null);
  const bulk = confirmed.some((row) => row.attendanceId !== null);

  return (
    <section aria-label="신청자" className="flex flex-col gap-6">
      {rows === undefined ? (
        <DataTable
          caption="신청자"
          columns={columns}
          rows={undefined}
          rowKey={(row) => row.id}
          empty=""
        />
      ) : rows.length === 0 ? (
        <p className="rounded-2xl bg-surface p-6 text-muted">
          아직 신청자가 없어요 — 동호회원이 신청하면 여기에 보여요.
        </p>
      ) : (
        GROUPS.map(({ label, statuses }) => {
          const groupRows = rows.filter((row) => statuses.includes(row.status));
          if (groupRows.length === 0) {
            return null;
          }
          const isConfirmed = label === '확정';
          return (
            <div key={label} className="flex flex-col gap-3">
              <h2 className="text-lg font-bold">
                {label} {groupRows.length}
              </h2>
              <DataTable
                caption={`${label} 신청자`}
                columns={columns}
                rows={groupRows}
                rowKey={(row) => row.id}
                {...(isConfirmed && bulk
                  ? {
                      selected,
                      onSelectedChange: setSelected,
                      isSelectable: (row: Row) => row.attendanceId !== null,
                      rowLabel: (row: Row) => `${row.somoimNickname} 고르기`,
                    }
                  : {})}
                empty=""
              />
            </div>
          );
        })
      )}
      <AttendanceBulkActions
        meetupId={meetupId}
        selected={selectedRows}
        onDone={() => setSelected(new Set())}
        returnFocus={returnFocus}
      />
      <ConfirmDialog
        open={openFor !== null}
        title={copy?.title ?? ''}
        description={copy?.description ?? ''}
        confirmLabel={copy?.confirmLabel ?? ''}
        tone="danger"
        pending={openFor !== null && pending.has(openFor)}
        returnFocus={returnFocus}
        onConfirm={() => {
          if (asking && openFor === asking.row.id) {
            run(asking.row, asking.action);
          }
        }}
        onCancel={() => setOpenFor(null)}
      />
    </section>
  );
}
