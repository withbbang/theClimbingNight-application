'use client';

import { useRef, useState, type ReactNode } from 'react';

import Link from 'next/link';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { adminDangerButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import { useToast } from '@/components/admin/Toast';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAdminMe } from '@/hooks/use-admin-me';
import { useAdminList, useDemoteAdmin, useRoleChanges } from '@/hooks/use-admin-members';
import { errorMessage } from '@/lib/error-message';
import { objectParticle } from '@/lib/korean';
import { formatDate, formatDateTime } from '@/lib/kst';
import { ROLE_LABEL } from '@/lib/member-labels';
import type { MemberResponse } from '@/types/api/member';
import type { RoleChangeLogResponse } from '@/types/api/role-change';

const WITHDRAWN = '탈퇴한 회원';

function SectionError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}): ReactNode {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted">{errorMessage(error)}</p>
      <button type="button" className={adminGhostButtonClass} onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}

const LOG_COLUMNS: Column<RoleChangeLogResponse>[] = [
  {
    key: 'what',
    header: '내용',
    cell: (log) => (
      <span>
        <span className="font-semibold">{log.actorNickname ?? WITHDRAWN}</span>
        {'님이 '}
        <span className="font-semibold">{log.targetNickname ?? WITHDRAWN}</span>
        {`님을 ${ROLE_LABEL[log.fromRole]}→${ROLE_LABEL[log.toRole]}`}
      </span>
    ),
  },
  {
    key: 'at',
    header: '시각',
    numeric: true,
    cell: (log) => formatDateTime(log.createdAt),
  },
];

/** 운영진 목록과 등급 변경 기록. 승급은 회원 표에서 하고 여기서는 내리기만 한다. */
export function AdminsPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const toast = useToast();
  const me = useAdminMe();
  const admins = useAdminList();
  const [logPage, setLogPage] = useState(0);
  const log = useRoleChanges(logPage);
  // 닫히는 동안에도 문구가 비지 않게 묻던 사람은 그대로 두고 열림만 끈다.
  const [asking, setAsking] = useState<MemberResponse | null>(null);
  const [open, setOpen] = useState(false);

  const demote = useDemoteAdmin((member) =>
    toast.show(`${member.nickname}님을 동호회원으로 바꿨어요`, 'success'),
  );

  const columns: Column<MemberResponse>[] = [
    {
      key: 'nickname',
      header: '앱 닉네임',
      cell: (admin) => (
        <span className="font-semibold">
          {admin.nickname}
          {admin.userId === me.data?.id && <span className="text-muted"> (나)</span>}
        </span>
      ),
    },
    {
      key: 'somoim',
      header: '소모임 닉네임',
      cell: (admin) => admin.somoimNickname ?? <span className="text-muted">명부 없음</span>,
    },
    {
      key: 'joinedAt',
      header: '가입',
      numeric: true,
      cell: (admin) => formatDate(admin.joinedAt),
    },
    {
      key: 'action',
      header: '작업',
      cell: (admin) =>
        admin.userId === me.data?.id ? null : (
          <button
            type="button"
            className={adminDangerButtonClass}
            aria-label={`${admin.nickname} 운영진에서 내리기`}
            // 처리 중에는 disabled 대신 aria-disabled: 초점이 빠지지 않게.
            aria-disabled={demote.isPending || undefined}
            onClick={() => {
              if (demote.isPending) {
                return;
              }
              setAsking(admin);
              setOpen(true);
            }}
          >
            내리기
          </button>
        ),
    },
  ];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 p-8 lg:p-12">
      <section aria-labelledby="admins-heading" className="flex flex-col gap-4">
        <h1
          id="admins-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight focus:outline-none"
        >
          운영진
          {admins.data && (
            <>
              {' '}
              <span className="tabular-nums">{admins.data.items.length}</span>명
            </>
          )}
        </h1>
        <p className="text-sm text-muted">
          운영진 지정은 회원 표에서 동호회원을 골라서 해요.{' '}
          <Link
            href="/admin/members?role=MEMBER"
            className="font-semibold text-text underline underline-offset-4"
          >
            회원 표 열기
          </Link>
        </p>
        {admins.isError && !admins.data ? (
          <SectionError
            title="운영진 목록을 불러오지 못했어요"
            error={admins.error}
            onRetry={() => void admins.refetch()}
          />
        ) : (
          <DataTable
            caption="운영진 목록"
            columns={columns}
            rows={admins.data?.items}
            rowKey={(admin) => admin.userId}
            empty="운영진이 없어요."
          />
        )}
      </section>

      <section aria-labelledby="role-log-heading" className="flex flex-col gap-4">
        <h2 id="role-log-heading" className="text-lg font-extrabold tracking-tight">
          등급 변경 기록
        </h2>
        {log.isError && !log.data ? (
          <SectionError
            title="등급 변경 기록을 불러오지 못했어요"
            error={log.error}
            onRetry={() => void log.refetch()}
          />
        ) : (
          <div
            className={`transition-opacity duration-200 ${log.isPlaceholderData ? 'opacity-60' : ''}`}
          >
            <DataTable
              caption="등급 변경 기록"
              columns={LOG_COLUMNS}
              rows={log.data?.items}
              rowKey={(row) => row.id}
              empty="아직 등급을 바꾼 기록이 없어요."
            />
          </div>
        )}
        {log.data && log.data.totalPages > 1 && (
          <Pagination page={logPage} totalPages={log.data.totalPages} onChange={setLogPage} />
        )}
      </section>

      <ConfirmDialog
        open={open}
        title="운영진에서 내릴까요?"
        description={
          asking
            ? `${asking.nickname}${objectParticle(asking.nickname)} 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요.`
            : ''
        }
        confirmLabel="내리기"
        tone="danger"
        pending={demote.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={() => {
          if (asking && !demote.isPending) {
            // 성공이든 실패든 끝나면 닫는다. 쓰기가 목록을 다시 받은 뒤 끝나므로 초점은 제목으로 간다.
            demote.mutate(asking, { onSettled: () => setOpen(false) });
          }
        }}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
