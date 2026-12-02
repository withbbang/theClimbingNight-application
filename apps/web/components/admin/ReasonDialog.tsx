'use client';

import { useId, useRef, useState } from 'react';

import { DialogFrame } from '@/components/admin/DialogFrame';
import {
  adminButtonClass,
  adminDangerButtonClass,
  adminGhostButtonClass,
} from '@/components/admin/styles';

/** API가 받는 사유 최대 길이. */
const REASON_MAX = 200;

interface ReasonDialogProps {
  open: boolean;
  title: string;
  /** 대상 이름과 결과를 적는다. */
  description: string;
  /** 사유 입력란 이름. */
  reasonLabel: string;
  confirmLabel: string;
  tone?: 'danger';
  /** 요청 중이면 확정 버튼을 막는다(초점은 그대로 둔다). */
  pending?: boolean;
  /** 닫힐 때 연 버튼이 사라졌으면 대신 초점을 받을 요소. */
  returnFocus?: () => HTMLElement | null;
  /** 앞뒤 공백을 뺀 사유. 비어 있으면 부르지 않는다. */
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** ConfirmDialog에 사유(1~200자) 입력을 더한 상자. 열면 입력란에 초점, 열 때마다 빈 칸으로 시작한다. */
export function ReasonDialog({
  open,
  title,
  description,
  reasonLabel,
  confirmLabel,
  tone,
  pending = false,
  returnFocus,
  onConfirm,
  onCancel,
}: ReasonDialogProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState('');
  // 다시 열면 지난번 사유를 지운다(렌더 중에 열림 변화를 보고 맞춘다).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason('');
    }
  }
  const trimmed = reason.trim();

  return (
    <DialogFrame
      open={open}
      title={title}
      description={description}
      pending={pending}
      initialFocus={inputRef}
      returnFocus={returnFocus}
      onCancel={onCancel}
    >
      <form
        className="mt-5 flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending && trimmed) {
            onConfirm(trimmed);
          }
        }}
      >
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={inputId} className="text-sm font-semibold">
            {reasonLabel}
          </label>
          <span aria-hidden className="text-xs text-muted tabular-nums">
            {reason.length}/{REASON_MAX}
          </span>
        </div>
        <textarea
          ref={inputRef}
          id={inputId}
          value={reason}
          maxLength={REASON_MAX}
          rows={3}
          readOnly={pending}
          onChange={(event) => setReason(event.target.value)}
          className="w-full resize-none rounded-xl border border-border/40 bg-background px-3 py-2 text-sm placeholder:text-muted"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={adminGhostButtonClass} onClick={onCancel}>
            취소
          </button>
          <button
            type="submit"
            className={tone === 'danger' ? adminDangerButtonClass : adminButtonClass}
            disabled={!trimmed}
            // 보내는 중에는 disabled 대신 aria-disabled: 누른 버튼에서 초점이 빠지지 않게.
            aria-disabled={pending}
            aria-busy={pending}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}
