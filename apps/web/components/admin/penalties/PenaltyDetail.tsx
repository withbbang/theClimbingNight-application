'use client';

import { useRef, useState } from 'react';

import Link from 'next/link';

import { useQueryClient } from '@tanstack/react-query';

import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { adminDangerButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import {
  ADMIN_PENALTIES_KEY,
  useRevokePenalty,
  useRosterPenalties,
} from '@/hooks/use-admin-penalties';
import { isNotFound } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';
import { formatDate } from '@/lib/kst';
import type { PenaltyResponse, RosterPenaltiesResponse } from '@/types/api/penalty';

const TYPE_LABEL: Record<PenaltyResponse['type'], string> = {
  LATE_CANCEL: '늦은 취소',
  NO_SHOW: '노쇼',
};

const wrapClass = 'mx-auto flex max-w-3xl flex-col gap-6 p-8 lg:p-12';
const backClass = 'text-sm font-semibold underline underline-offset-4 hover:text-muted';

function Missing() {
  return (
    <div className={wrapClass}>
      <h1 className="text-2xl font-extrabold tracking-tight">명부에서 찾을 수 없어요</h1>
      <p className="text-muted">주소가 잘못됐거나 명부에 없는 사람이에요.</p>
      <Link href="/admin/penalties" className={backClass}>
        블랙리스트로
      </Link>
    </div>
  );
}

/** 한 사람의 블랙리스트 기록. 취소는 사유를 받아 한 건씩 한다. */
export function PenaltyDetail({ rosterId }: { rosterId: number | null }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const query = useRosterPenalties(rosterId);
  // 닫히는 동안에도 문구가 비지 않게 묻던 기록은 그대로 두고 열림만 끈다.
  const [asking, setAsking] = useState<PenaltyResponse | null>(null);
  const [open, setOpen] = useState(false);
  const revoke = useRevokePenalty();

  /** 방금 다시 받은 기록에서 이 기록이 더는 활성이 아닌지. 쓰기가 다시 받기를 기다린 뒤라 캐시가 새것이다. */
  function isGone(id: number) {
    const fresh = client.getQueryData<RosterPenaltiesResponse>([
      ...ADMIN_PENALTIES_KEY,
      'roster',
      rosterId,
    ]);
    return fresh !== undefined && !fresh.penalties.some((p) => p.id === id && p.active);
  }

  function onRevoke(reason: string) {
    if (!asking || revoke.isPending) {
      return;
    }
    const { id } = asking;
    revoke.mutate(
      { id, reason },
      {
        // 취소됐거나 다른 운영진이 먼저 취소했으면 닫는다. 대상이 남아 있으면 적은 사유를 지키려 열어 둔다.
        onSettled: (_data, error) => {
          if (!error || isGone(id)) {
            setOpen(false);
          }
        },
      },
    );
  }

  if (rosterId === null || isNotFound(query.error)) {
    return <Missing />;
  }
  if (!query.data) {
    return (
      <div className={wrapClass}>
        <h1 className="text-2xl font-extrabold tracking-tight">블랙리스트 기록</h1>
        {query.isError ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
            <p className="font-semibold">기록을 불러오지 못했어요</p>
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
          <p role="status" className="text-sm text-muted">
            불러오는 중…
          </p>
        )}
      </div>
    );
  }

  const roster = query.data;
  return (
    <div className={wrapClass}>
      <Link href="/admin/penalties" className={backClass}>
        블랙리스트로
      </Link>
      <div className="flex flex-col gap-1">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight focus:outline-none"
        >
          {roster.somoimNickname}
        </h1>
        <p className="text-muted">
          누적 <span className="tabular-nums">{roster.totalCount}</span>회, 최근 3개월{' '}
          <span className="tabular-nums">{roster.recentCount}</span>회
        </p>
      </div>

      {roster.penalties.length === 0 ? (
        <p className="rounded-2xl bg-surface p-6 text-muted">기록이 없어요</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {roster.penalties.map((penalty) => (
            <li
              key={penalty.id}
              className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-surface p-4 ${
                penalty.active ? '' : 'opacity-60'
              }`}
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="font-semibold">{penalty.meetupTitle}</p>
                <p className="text-sm text-muted">
                  <span className="tabular-nums">{formatDate(penalty.meetupStartsAt)}</span>
                  {' · '}
                  {TYPE_LABEL[penalty.type]}
                </p>
                {!penalty.active && (
                  <p className="text-sm">
                    취소됨{penalty.revokeReason ? ` · ${penalty.revokeReason}` : ''}
                  </p>
                )}
              </div>
              {penalty.active && (
                <button
                  type="button"
                  className={adminDangerButtonClass}
                  aria-label={`${penalty.meetupTitle} 기록 취소`}
                  onClick={() => {
                    setAsking(penalty);
                    setOpen(true);
                  }}
                >
                  기록 취소
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ReasonDialog
        open={open}
        title={asking ? `${asking.meetupTitle} 기록을 취소할까요?` : ''}
        description={
          asking
            ? `${roster.somoimNickname}님의 '${asking.meetupTitle}' 기록을 취소해요. 취소한 기록은 횟수에서 빠지고, 본인에게 사유가 보여요.`
            : ''
        }
        reasonLabel="취소 사유"
        confirmLabel="기록 취소 확정"
        tone="danger"
        pending={revoke.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={onRevoke}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
