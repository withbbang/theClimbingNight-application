'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { AnimatePresence, motion } from 'motion/react';

type ToastTone = 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastApi {
  show(message: string, tone?: ToastTone): void;
}

// 오류는 읽고 대처할 시간이 더 필요하다.
const TOAST_MS: Record<ToastTone, number> = { success: 4000, error: 8000 };

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
    };
  }, []);

  const show = useCallback((message: string, tone: ToastTone = 'success') => {
    nextId.current += 1;
    const id = nextId.current;
    setItems((prev) => [...prev, { id, message, tone }]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, TOAST_MS[tone]);
    timers.current.add(timer);
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext value={api}>
      {children}
      {/* 늘 있는 영역이어야 새 알림을 스크린리더가 읽는다. 오류만 alert로 끼어든다. */}
      <div
        role="status"
        aria-live="polite"
        aria-label="알림"
        className="pointer-events-none fixed right-6 bottom-6 z-60 flex w-80 flex-col gap-2"
      >
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div
              key={item.id}
              layout
              role={item.tone === 'error' ? 'alert' : undefined}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
              className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-border/40 bg-surface px-4 py-3 text-sm font-medium text-text shadow-[0_12px_32px_-12px_var(--shadow-rail)]"
            >
              {item.tone === 'error' ? (
                <WarningCircleIcon
                  aria-hidden
                  size={20}
                  weight="fill"
                  className="shrink-0 text-danger"
                />
              ) : (
                <CheckCircleIcon
                  aria-hidden
                  size={20}
                  weight="fill"
                  className="shrink-0 text-text"
                />
              )}
              <span>{item.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}

/** 짧은 결과 알림. 성공은 4초, 오류는 8초 뒤 사라지고 여러 개가 쌓인다. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) {
    throw new Error('useToast는 ToastProvider 안에서만 쓴다.');
  }
  return api;
}
