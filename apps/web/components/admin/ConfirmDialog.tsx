'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { AnimatePresence, motion } from 'motion/react';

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

const noop = () => () => {};

/**
 * 되돌리기 어려운 작업 앞에 묻는다. 열면 취소에 초점, Esc로 닫힘, 닫으면 연 버튼으로 초점이 돌아간다.
 * 처리 중에는 뒷배경을 눌러도 닫히지 않는다(Esc·취소는 닫힘).
 * 줄을 없애는 작업은 다시 받은 뒤(또는 줄이 빠지는 같은 커밋에서) 닫아야 연 버튼이 사라진 것을 알고 `returnFocus`로 넘어간다.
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
  const id = useId();
  // 닫는 렌더에서 넘긴 값도 쓰이게 한다. 레이아웃 effect는 같은 커밋의 passive effect 정리(초점 되돌리기)보다 먼저 돈다.
  const returnFocusRef = useRef(returnFocus);
  useLayoutEffect(() => {
    returnFocusRef.current = returnFocus;
  });
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // 서버 렌더에는 document가 없어 포털을 열지 않는다.
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      // 나가는 중인 막대(inert) 안의 버튼은 곧 사라지니 없는 것으로 본다.
      if (opener?.isConnected && !opener.closest('[inert]')) {
        opener.focus();
        return;
      }
      const fallback = returnFocusRef.current?.();
      if (!fallback) {
        return;
      }
      if (!fallback.hasAttribute('tabindex')) {
        fallback.tabIndex = -1;
      }
      fallback.focus();
    };
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) {
      return;
    }
    // 초점이 대화상자 밖으로 나가지 않게 처음과 끝을 잇는다.
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  if (!mounted) {
    return null;
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="confirm" className="fixed inset-0 z-50 grid place-items-center p-6">
          <motion.div
            aria-hidden
            className="absolute inset-0 bg-rail/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={pending ? undefined : onCancel}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-description`}
            onKeyDown={onKeyDown}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 480, damping: 34 }}
            className="relative w-full max-w-md rounded-3xl bg-surface p-6 text-text shadow-[0_24px_64px_-24px_var(--shadow-rail)]"
          >
            <h2 id={`${id}-title`} className="text-lg leading-snug font-bold">
              {title}
            </h2>
            <p id={`${id}-description`} className="mt-2 text-sm text-muted">
              {description}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                className={adminGhostButtonClass}
                onClick={onCancel}
              >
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
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
