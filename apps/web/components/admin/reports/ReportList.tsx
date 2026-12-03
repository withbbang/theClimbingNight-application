'use client';

import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { SectionError } from '@/components/admin/SectionError';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminReports, useReportAction } from '@/hooks/use-admin-reports';
import { TARGET_TYPE_LABEL, targetName, type ReportActionSpec } from '@/lib/report-actions';
import type { ReportTargetResponse } from '@/types/api/moderation';

import { ReportCard } from './ReportCard';

const cardKey = (target: Pick<ReportTargetResponse, 'targetType' | 'targetId'>) =>
  `${target.targetType}-${target.targetId}`;

interface Asking {
  target: ReportTargetResponse;
  spec: ReportActionSpec;
}

/**
 * 신고가 들어온 대상을 카드로 보이고 숨김·복원·기각을 처리한다.
 * 조치는 목록을 다시 받은 뒤 끝나므로(다른 운영진이 먼저 처리한 400·409 포함) 카드가 사라지면 초점이 제목으로 간다.
 */
export function ReportList() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(0);
  const query = useAdminReports(page);
  const act = useReportAction();
  // 닫히는 동안에도 문구가 비지 않게 물은 내용은 두고 열림만 끈다.
  const [asking, setAsking] = useState<Asking | null>(null);
  // 열린 상자가 어느 대상의 것인지. 앞 요청이 늦게 끝나도 다른 대상의 새 상자는 닫지 않는다.
  const [openFor, setOpenFor] = useState<string | null>(null);

  // 마지막 카드를 처리해 이 페이지가 비면 앞 페이지로 간다.
  if (query.data && !query.isPlaceholderData && query.data.items.length === 0 && page > 0) {
    setPage(page - 1);
  }

  const sendingKey = act.isPending && act.variables ? cardKey(act.variables) : null;

  function confirm() {
    if (!asking || act.isPending) {
      return;
    }
    const { target, spec } = asking;
    act.mutate(
      { targetType: target.targetType, targetId: target.targetId, action: spec.action },
      // 성공하든 실패하든 목록을 새로 받았다. 실패 알림은 훅이 띄운다.
      { onSettled: () => setOpenFor((current) => (current === cardKey(target) ? null : current)) },
    );
  }

  const items = query.data?.items;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-8 lg:p-12">
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl font-extrabold tracking-tight focus:outline-none"
      >
        신고
      </h1>

      {query.isError && !query.data ? (
        <SectionError
          title="신고 목록을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : !items ? (
        <p role="status" className="text-muted text-sm">
          불러오는 중…
        </p>
      ) : items.length === 0 ? (
        <div className="bg-surface rounded-2xl p-8">
          <p className="font-semibold">처리할 신고가 없어요</p>
          <p className="text-muted mt-1 text-sm">
            회원이 게시물이나 사용자를 신고하면 여기에 보여요.
          </p>
        </div>
      ) : (
        <ul
          aria-label="신고 목록"
          className={`flex flex-col gap-4 transition-opacity duration-200 ${
            query.isPlaceholderData ? 'opacity-60' : ''
          }`}
        >
          {items.map((target) => (
            <ReportCard
              key={cardKey(target)}
              target={target}
              sending={sendingKey === cardKey(target) ? (act.variables?.action ?? null) : null}
              onAct={(spec) => {
                setAsking({ target, spec });
                setOpenFor(cardKey(target));
              }}
            />
          ))}
        </ul>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination page={page} totalPages={query.data.totalPages} onChange={setPage} />
      )}

      <ConfirmDialog
        open={openFor !== null}
        title={asking ? `${targetName(asking.target)} ${asking.spec.label}` : ''}
        description={
          asking
            ? `${TARGET_TYPE_LABEL[asking.target.targetType]} 신고 ${asking.target.reportCount}건을 처리해요. ${asking.spec.message}`
            : ''
        }
        confirmLabel={asking ? `${asking.spec.label} 확정` : ''}
        tone={asking?.spec.danger ? 'danger' : undefined}
        pending={act.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={confirm}
        onCancel={() => setOpenFor(null)}
      />
    </div>
  );
}
