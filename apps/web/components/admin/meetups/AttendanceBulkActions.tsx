'use client';

import { useId, useState } from 'react';

import { BulkBar } from '@/components/admin/BulkBar';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import {
  adminButtonClass,
  adminDangerButtonClass,
  adminGhostButtonClass,
} from '@/components/admin/styles';
import { useToast } from '@/components/admin/Toast';
import { useMeetupWrite } from '@/hooks/use-admin-meetup';
import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { errorMessage } from '@/lib/error-message';
import { objectParticle } from '@/lib/korean';
import type { AttendanceResult } from '@/types/api/attendance';
import type { MeetupApplicationAdminResponse } from '@/types/api/meetup';

export const ATTENDANCE_LABEL: Record<AttendanceResult, string> = {
  ATTENDED: '참석',
  EXCUSED: '불참',
  NO_SHOW: '노쇼',
};

/** "참석으로 표시", "3명을 노쇼로 바꿨어요". */
const TO_LABEL: Record<AttendanceResult, string> = {
  ATTENDED: '참석으로',
  EXCUSED: '불참으로',
  NO_SHOW: '노쇼로',
};

/** 일괄 처리가 진행 중인지 `useIsMutating`으로 볼 때 쓰는 키. */
export const bulkAttendanceKey = (meetupId: number) =>
  ['admin', 'meetups', meetupId, 'bulk-attendance'] as const;

/** API가 한 번에 받는 참석 기록 수. */
export const BULK_LIMIT = 100;

interface AttendanceBulkActionsProps {
  meetupId: number;
  /** 고른 확정자. 모두 참석 기록이 있다. */
  selected: MeetupApplicationAdminResponse[];
  /** 요청이 끝나 신청자를 다시 받은 뒤(성공·실패 모두) 부른다. 고른 줄을 비운다. */
  onDone: () => void;
  /** 막대가 사라져 연 버튼이 없을 때 초점을 받을 요소(벙 제목). */
  returnFocus: () => HTMLElement | null;
}

/**
 * 고른 확정자의 참석 결과를 한꺼번에 바꾼다. 전부 아니면 전무라 실패하면 아무도 바뀌지 않는다.
 * 노쇼는 한 명마다 블랙리스트가 되니 한 번 더 묻고, 참석·불참은 바로 보낸다(노쇼였던 줄의 블랙리스트 취소는 API가 한다).
 */
export function AttendanceBulkActions({
  meetupId,
  selected,
  onDone,
  returnFocus,
}: AttendanceBulkActionsProps) {
  const hintId = useId();
  const toast = useToast();
  const [asking, setAsking] = useState(false);

  const write = useMeetupWrite(
    meetupId,
    ({ ids, result }: { ids: number[]; result: AttendanceResult }) =>
      adminMeetupApi.correctMany(meetupId, ids, result),
    {
      mutationKey: bulkAttendanceKey(meetupId),
      errorMessage: (error) => `아무도 바뀌지 않았어요. ${errorMessage(error)}` },
  );

  const tooMany = selected.length > BULK_LIMIT;
  const locked = tooMany || write.isPending;

  function send(result: AttendanceResult) {
    if (locked) {
      return;
    }
    const ids = selected
      .map((row) => row.attendanceId)
      .filter((id): id is number => id !== null)
      .sort((a, b) => a - b);
    write.mutate(
      { ids, result },
      {
        // useAdminMutation의 success는 고정 문구라 결과별 문구는 여기서 띄운다.
        onSuccess: () => toast.show(`${ids.length}명을 ${TO_LABEL[result]} 바꿨어요`, 'success'),
        onSettled: () => {
          // 막대가 사라지므로 초점을 제목으로 옮긴다. 확인 상자도 같은 커밋에서 닫는다.
          onDone();
          setAsking(false);
          returnFocus()?.focus();
        },
      },
    );
  }

  const names = selected.map((row) => row.somoimNickname).join(', ');

  return (
    <>
      <BulkBar count={selected.length}>
        {tooMany && (
          <p id={hintId} className="max-w-60 text-xs leading-snug text-rail-muted">
            한 번에 {BULK_LIMIT}명까지 바꿀 수 있어요.
          </p>
        )}
        {(['ATTENDED', 'EXCUSED'] as const).map((result) => (
          <button
            key={result}
            type="button"
            className={result === 'ATTENDED' ? adminButtonClass : adminGhostButtonClass}
            disabled={tooMany}
            aria-disabled={write.isPending || undefined}
            aria-describedby={tooMany ? hintId : undefined}
            onClick={() => send(result)}
          >
            {TO_LABEL[result]} 표시
          </button>
        ))}
        <button
          type="button"
          className={adminDangerButtonClass}
          disabled={tooMany}
          aria-disabled={write.isPending || undefined}
          aria-describedby={tooMany ? hintId : undefined}
          onClick={() => {
            if (!locked) {
              setAsking(true);
            }
          }}
        >
          노쇼로 표시
        </button>
      </BulkBar>
      <ConfirmDialog
        open={asking}
        title="노쇼로 바꿀까요?"
        description={`${names}${objectParticle(names)} 노쇼로 바꿔요. 한 명마다 블랙리스트에 1회 기록돼요.`}
        confirmLabel="노쇼 확정"
        tone="danger"
        pending={write.isPending}
        returnFocus={returnFocus}
        onConfirm={() => send('NO_SHOW')}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
