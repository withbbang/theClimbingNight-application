'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import { AnimatePresence, motion } from 'motion/react';

export interface DialogFrameProps {
  open: boolean;
  title: string;
  description: string;
  /** 처리 중이면 뒷배경을 눌러도 닫히지 않는다(Esc·취소는 닫힘). */
  pending: boolean;
  /** 열 때 초점을 받을 요소. */
  initialFocus: RefObject<HTMLElement | null>;
  /** 닫힐 때 연 버튼이 사라졌으면(예: 그 줄이 목록에서 빠짐) 대신 초점을 받을 요소. */
  returnFocus?: () => HTMLElement | null;
  onCancel: () => void;
  /** 설명 아래 내용과 버튼. */
  children: ReactNode;
}

const noop = () => () => {};
// 꺼진 버튼은 Tab으로 갈 수 없으니 가두기에서 뺀다.
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

/**
 * 관리자 화면의 묻는 상자 틀. 포털, 초점 가두기, Esc 닫기, 닫으면 연 버튼으로 초점 되돌리기를 맡는다.
 * 줄을 없애는 작업은 다시 받은 뒤(또는 줄이 빠지는 같은 커밋에서) 닫아야 연 버튼이 사라진 것을 알고 `returnFocus`로 넘어간다.
 */
export function DialogFrame({
  open,
  title,
  description,
  pending,
  initialFocus,
  returnFocus,
  onCancel,
  children,
}: DialogFrameProps) {
  const id = useId();
  // 닫는 렌더에서 넘긴 값도 쓰이게 한다. 레이아웃 effect는 같은 커밋의 passive effect 정리(초점 되돌리기)보다 먼저 돈다.
  const returnFocusRef = useRef(returnFocus);
  useLayoutEffect(() => {
    returnFocusRef.current = returnFocus;
  });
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
    initialFocus.current?.focus();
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
  }, [open, initialFocus]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      // 한글 조합 중 Esc는 조합만 취소한다.
      if (event.nativeEvent.isComposing) {
        return;
      }
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) {
      return;
    }
    // 초점이 대화상자 밖으로 나가지 않게 처음과 끝을 잇는다.
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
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
        <div key="dialog" className="fixed inset-0 z-50 grid place-items-center p-6">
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
            className="relative w-full max-w-md rounded-3xl border border-lift-edge bg-surface p-6 text-text shadow-[0_24px_64px_-24px_var(--shadow-rail)]"
          >
            <h2 id={`${id}-title`} className="text-lg leading-snug font-bold">
              {title}
            </h2>
            <p id={`${id}-description`} className="mt-2 text-sm text-muted">
              {description}
            </p>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
