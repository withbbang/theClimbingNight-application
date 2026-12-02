'use client';

import { useRef, useState, type ReactNode } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { adminButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import { useToast } from '@/components/admin/Toast';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import {
  ADMIN_REQUESTS_KEY,
  useAdminRequests,
  useApproveRequest,
  useBulkApprove,
  useRejectRequest,
} from '@/hooks/use-admin-requests';
import { defaultChoice, type Choice } from '@/lib/default-choice';
import { errorMessage } from '@/lib/error-message';
import { formatDateTime } from '@/lib/kst';
import type { PageResponse } from '@/types/api/common';
import type { BulkApproveResponse, MembershipReviewItemResponse } from '@/types/api/membership';

import { RosterChoice } from './RosterChoice';

function bulkResultMessage({ approvedCount, skippedCount }: BulkApproveResponse) {
  const approved =
    approvedCount > 0 ? `${approvedCount}건을 승인했어요.` : '한꺼번에 승인할 신청이 없었어요.';
    // skipped는 대상이었지만 처리 중 실패한 수다.
  return skippedCount > 0
    ? `${approved} ${skippedCount}건은 처리하지 못했어요. 다른 운영진이 먼저 처리했을 수 있어요.`
    : approved;
}

function TableError({ error, onRetry }: { error: unknown; onRetry: () => void }): ReactNode {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
      <p className="font-semibold">승인 대기 목록을 불러오지 못했어요</p>
      <p className="text-sm text-muted">{errorMessage(error)}</p>
      <button type="button" className={adminGhostButtonClass} onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}

/**
 * 동호회원 인증 신청을 명부에 이어 승인하거나 사유와 함께 거절한다.
 * 쓰기는 목록을 다시 받은 뒤 끝나므로, 줄이 사라지면(다른 운영진이 먼저 처리한 409 포함) 초점을 제목으로 옮긴다.
 */
export function RequestTable() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(0);
  const query = useAdminRequests(page);
  const rows = query.data?.items;
  // 고른 명부는 신청 id별로 둔다. 없으면 기본값(defaultChoice)을 쓴다.
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  // 닫히는 동안에도 문구가 비지 않게 거절할 신청은 그대로 두고 열림만 끈다.
  const [rejecting, setRejecting] = useState<MembershipReviewItemResponse | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  // 마지막 줄을 처리해 이 페이지가 비면 앞 페이지로 간다.
  if (query.data && !query.isPlaceholderData && query.data.items.length === 0 && page > 0) {
    setPage(page - 1);
  }

  /** 방금 다시 받은 목록에서 이 신청이 빠졌는지. 쓰기가 다시 받기를 기다린 뒤라 캐시가 새것이다. */
  function isGone(id: number) {
    const fresh = client.getQueryData<PageResponse<MembershipReviewItemResponse>>([
      ...ADMIN_REQUESTS_KEY,
      page,
    ]);
    return fresh !== undefined && !fresh.items.some((request) => request.id === id);
  }

  const approve = useApproveRequest(({ request }) => {
    toast.show(`${request.user.nickname}님을 승인했어요`, 'success');
  });
  const reject = useRejectRequest(({ request }) => {
    toast.show(`${request.user.nickname}님의 신청을 거절했어요`, 'success');
  });
  const bulk = useBulkApprove((result) => toast.show(bulkResultMessage(result), 'success'));
  const busy = approve.isPending || reject.isPending || bulk.isPending;

  function choiceOf(request: MembershipReviewItemResponse): Choice {
    return request.id in choices ? choices[request.id] : defaultChoice(request);
  }

  function onApprove(request: MembershipReviewItemResponse) {
    const choice = choiceOf(request);
    if (busy || choice === null) {
      return;
    }
    approve.mutate(
      { request, body: choice === 'NEW' ? { createNew: true } : { rosterMemberId: choice.id } },
      {
        onSettled: () => {
          // 누른 버튼이 줄과 함께 사라지기 전에 초점을 제목으로 옮긴다.
          if (isGone(request.id)) {
            headingRef.current?.focus();
          }
        },
      },
    );
  }

  function onReject(reason: string) {
    if (!rejecting) {
      return;
    }
    const request = rejecting;
    reject.mutate(
      { request, reason },
      {
        // 거절됐거나 줄이 사라졌으면(이미 처리됨) 닫는다. 같은 커밋에서 줄이 빠져 제목으로 초점이 간다.
        // 실패하고 줄이 남았으면 열어 두어 적은 사유로 다시 해 볼 수 있게 한다.
        onSettled: (_data, error) => {
          if (!error || isGone(request.id)) {
            setRejectOpen(false);
          }
        },
      },
    );
  }

  const columns: Column<MembershipReviewItemResponse>[] = [
    {
      key: 'nickname',
      header: '앱 닉네임',
      cell: (request) => <span className="font-semibold">{request.user.nickname}</span>,
    },
    {
      key: 'somoim',
      header: '소모임 닉네임',
      cell: (request) => request.somoimNickname,
    },
    {
      key: 'createdAt',
      header: '신청',
      numeric: true,
      cell: (request) => (
        <span className="whitespace-nowrap">{formatDateTime(request.createdAt)}</span>
      ),
    },
    {
      key: 'roster',
      header: '연결할 명부',
      cell: (request) => (
        <RosterChoice
          request={request}
          choice={choiceOf(request)}
          disabled={busy}
          onChange={(choice) => setChoices((prev) => ({ ...prev, [request.id]: choice }))}
        />
      ),
    },
    {
      key: 'action',
      header: '작업',
      cell: (request) => {
        const name = request.user.nickname;
        const sending = approve.isPending && approve.variables?.request.id === request.id;
        return (
          <div className="flex gap-2">
            <button
              type="button"
              className={adminButtonClass}
              aria-label={`${name} 승인`}
              disabled={choiceOf(request) === null}
              // 보내는 중에는 disabled 대신 aria-disabled: 누른 버튼에서 초점이 빠지지 않게.
              aria-disabled={busy}
              aria-busy={sending}
              onClick={() => onApprove(request)}
            >
              승인
            </button>
            <button
              type="button"
              className={adminGhostButtonClass}
              aria-label={`${name} 거절`}
              aria-disabled={busy}
              onClick={() => {
                if (busy) {
                  return;
                }
                setRejecting(request);
                setRejectOpen(true);
              }}
            >
              거절
            </button>
          </div>
        );
      },
    },
  ];

  const total = query.data?.totalElements ?? 0;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-extrabold tracking-tight focus:outline-none"
          >
            승인 대기
            {query.data && (
              <>
                {' '}
                <span className="tabular-nums">{total}</span>건
              </>
            )}
          </h1>
          <p className="text-sm text-muted">
            명부에 이어 승인하면 동호회원이 돼요. 명부 후보가 하나로 정해진 신청은 한꺼번에 승인할
            수 있어요.
          </p>
        </div>
        {total > 0 && (
          <button
            type="button"
            className={adminButtonClass}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) {
                setBulkOpen(true);
              }
            }}
          >
            일괄 승인
          </button>
        )}
      </div>

      {query.isError && !query.data ? (
        <TableError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div
          className={`transition-opacity duration-200 ${query.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          <DataTable
            caption="승인 대기 목록"
            columns={columns}
            rows={rows}
            rowKey={(request) => request.id}
            empty="기다리는 신청이 없어요 — 동호회원 인증을 신청하면 여기에 보여요."
          />
        </div>
      )}

      {query.data && query.data.totalPages > 1 && (
        <Pagination page={page} totalPages={query.data.totalPages} onChange={setPage} />
      )}

      <ReasonDialog
        open={rejectOpen}
        title={rejecting ? `${rejecting.user.nickname}의 신청을 거절할까요?` : ''}
        description={
          rejecting
            ? `${rejecting.user.nickname}(소모임 ${rejecting.somoimNickname})의 동호회원 인증 신청을 거절해요. 신청한 사람에게 사유가 보여요.`
            : ''
        }
        reasonLabel="거절 사유"
        confirmLabel="거절"
        tone="danger"
        pending={reject.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={onReject}
        onCancel={() => setRejectOpen(false)}
      />

      <ConfirmDialog
        open={bulkOpen}
        title="일괄 승인할까요?"
        description="명부 후보가 하나로 정해진 신청을 모두 승인해요. 나머지는 그대로 남아요."
        confirmLabel="모두 승인"
        pending={bulk.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={() => {
          if (!bulk.isPending) {
            // 응답을 받지 못했어도 닫는다: 알림이 목록을 새로고침하라고 안내한다.
            bulk.mutate(undefined, { onSettled: () => setBulkOpen(false) });
          }
        }}
        onCancel={() => setBulkOpen(false)}
      />
    </div>
  );
}
