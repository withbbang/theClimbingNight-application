'use client';

import { useId, useState } from 'react';

import { BulkBar } from '@/components/admin/BulkBar';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { adminButtonClass, adminDangerButtonClass } from '@/components/admin/styles';
import { useToast } from '@/components/admin/Toast';
import { useMemberBulkWrite, type MemberBulkKind } from '@/hooks/use-admin-members';
import { isAuthRequired } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';
import { objectParticle } from '@/lib/korean';
import type { MemberResponse } from '@/types/api/member';

interface MemberBulkActionsProps {
  /** 지금 보이는 줄 가운데 고른 회원. 표의 순서대로. */
  selected: MemberResponse[];
  /** 작업이 끝나 목록을 다시 받은 뒤 부른다. 고른 줄을 비운다. */
  onDone: () => void;
  /** 줄이 사라져 연 버튼이 없을 때 초점을 받을 요소(표 제목). */
  returnFocus: () => HTMLElement | null;
}

// 오류 알림이 화면을 덮지 않게 이름별 알림은 이만큼만 띄우고 나머지는 한 줄로 센다.
const MAX_FAILURE_TOASTS = 3;

function confirmCopy(kind: MemberBulkKind, members: MemberResponse[]) {
  const names = members.map((member) => member.nickname).join(', ');
  const particle = objectParticle(names);
  switch (kind) {
    case 'promote':
      return {
        title: '운영진으로 승급할까요?',
        description: `${names}${particle} 운영진으로 바꿔요. 앱을 다시 열면 운영진 메뉴가 생겨요.`,
        confirmLabel: '승급',
      };
    case 'demote':
      return {
        title: '운영진에서 내릴까요?',
        description: `${names}${particle} 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요.`,
        confirmLabel: '내리기',
      };
    case 'revoke':
      return {
        title: '동호회원 자격을 해제할까요?',
        description: `${names}의 동호회원 자격을 해제해요. 일반회원이 되고 다가오는 벙 신청도 취소돼요. 참석 기록은 남아요.`,
        confirmLabel: '자격 해제',
      };
  }
}

/** 고른 회원을 한꺼번에 승급·강등·자격 해제한다. 고른 사람이 모두 그 작업의 대상일 때만 버튼이 켜진다. */
export function MemberBulkActions({ selected, onDone, returnFocus }: MemberBulkActionsProps) {
  const hintId = useId();
  const toast = useToast();
  const [asking, setAsking] = useState<MemberBulkKind | null>(null);

  const write = useMemberBulkWrite(({ done, failed }, { kind }) => {
    if (done.length > 0) {
      toast.show(
        kind === 'revoke' ? `${done.length}명의 자격을 해제했어요` : `${done.length}명을 바꿨어요`,
        'success',
      );
    }
    // 401에서 멈춘 나머지는 이름별로 알리지 않고 한 번만 알린다(세션은 다시 받는 목록의 401로 셸이 확인한다).
    const stopped = failed.filter(({ error }) => isAuthRequired(error));
    const named = failed.filter(({ error }) => !isAuthRequired(error));
    for (const { item, error } of named.slice(0, MAX_FAILURE_TOASTS)) {
      toast.show(`${item.nickname}: ${errorMessage(error)}`, 'error');
    }
    if (named.length > MAX_FAILURE_TOASTS) {
      toast.show(`그 밖에 ${named.length - MAX_FAILURE_TOASTS}명도 하지 못했어요.`, 'error');
    }
    if (stopped.length > 0) {
      toast.show(`${stopped.length}명은 하지 못했어요. ${errorMessage(stopped[0].error)}`, 'error');
    }
    // 줄이 빠지는 같은 커밋에서 닫아야 확인 상자가 제목으로 초점을 돌린다.
    onDone();
    setAsking(null);
  });

  const allMembers = selected.length > 0 && selected.every((member) => member.role === 'MEMBER');
  const allAdmins = selected.length > 0 && selected.every((member) => member.role === 'ADMIN');
  const canPromote = allMembers && selected.every((member) => member.rosterMemberId !== null);

  let hint: string | null = null;
  if (allMembers && !canPromote) {
    hint = '명부에 연결된 동호회원만 승급할 수 있어요';
  } else if (!allMembers && !allAdmins) {
    hint = '등급이 같은 회원끼리 골라야 바꿀 수 있어요';
  }
  const describedBy = hint ? hintId : undefined;

  const copy = asking ? confirmCopy(asking, selected) : null;

  return (
    <>
      <BulkBar count={selected.length}>
        {hint && (
          <p id={hintId} className="max-w-60 text-xs leading-snug text-rail-muted">
            {hint}
          </p>
        )}
        <button
          type="button"
          className={adminButtonClass}
          disabled={!canPromote}
          aria-describedby={describedBy}
          onClick={() => setAsking('promote')}
        >
          운영진으로 승급
        </button>
        <button
          type="button"
          className={adminDangerButtonClass}
          disabled={!allAdmins}
          aria-describedby={allAdmins ? undefined : describedBy}
          onClick={() => setAsking('demote')}
        >
          운영진에서 내리기
        </button>
        <button
          type="button"
          className={adminDangerButtonClass}
          disabled={!allMembers}
          aria-describedby={allMembers ? undefined : describedBy}
          onClick={() => setAsking('revoke')}
        >
          자격 해제
        </button>
      </BulkBar>
      <ConfirmDialog
        open={asking !== null}
        title={copy?.title ?? ''}
        description={copy?.description ?? ''}
        confirmLabel={copy?.confirmLabel ?? ''}
        tone={asking === 'promote' ? undefined : 'danger'}
        pending={write.isPending}
        returnFocus={returnFocus}
        onConfirm={() => {
          if (asking) {
            write.mutate({ kind: asking, members: selected });
          }
        }}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
