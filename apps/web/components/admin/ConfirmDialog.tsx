'use client';

import { useRef } from 'react';

import { DialogFrame } from './DialogFrame';
import { adminButtonClass, adminDangerButtonClass, adminGhostButtonClass } from './styles';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 대상 이름과 결과를 적는다. */
  description: string;
  confirmLabel: string;
  tone?: 'danger';
  /** 요청 중이면 확인 버튼을 막는다(초점은 그대로 둔다). */
  pending?: boolean;
  /** 닫힐 때 연 버튼이 사라졌으면(예: 그 줄이 목록에서 빠짐) 대신 초점을 받을 요소. */
  returnFocus?: () => HTMLElement | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 되돌리기 어려운 작업 앞에 묻는다. 열면 취소에 초점, Esc로 닫힘, 닫으면 연 버튼으로 초점이 돌아간다.
 * 처리 중에는 뒷배경을 눌러도 닫히지 않는다(Esc·취소는 닫힘).
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone,
  pending = false,
  returnFocus,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <DialogFrame
      open={open}
      title={title}
      description={description}
      pending={pending}
      initialFocus={cancelRef}
      returnFocus={returnFocus}
      onCancel={onCancel}
    >
      <div className="mt-6 flex justify-end gap-2">
        <button ref={cancelRef} type="button" className={adminGhostButtonClass} onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className={tone === 'danger' ? adminDangerButtonClass : adminButtonClass}
          // disabled를 쓰면 누른 버튼에서 초점이 body로 빠져 Esc와 Tab 가두기가 멈춘다.
          aria-disabled={pending}
          aria-busy={pending}
          onClick={pending ? undefined : onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </DialogFrame>
  );
}
