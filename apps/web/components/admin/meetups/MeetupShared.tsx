import type { ReactNode } from 'react';

import Link from 'next/link';

export const wrapClass = 'mx-auto flex max-w-2xl flex-col gap-6 p-8 lg:p-12';
export const backClass = 'text-sm font-semibold underline underline-offset-4 hover:text-muted';
export const inputClass =
  'min-h-10 w-full rounded-xl border border-border/40 bg-background px-3 py-2 text-sm aria-invalid:border-danger disabled:opacity-60';

export function MeetupMissing() {
  return (
    <div className={wrapClass}>
      <h1 className="text-2xl font-extrabold tracking-tight">벙을 찾을 수 없어요</h1>
      <p className="text-muted">주소가 잘못됐거나 없는 벙이에요.</p>
      <Link href="/admin/meetups" className={backClass}>
        벙 목록으로
      </Link>
    </div>
  );
}

/** 라벨, 입력, 도움말·오류를 한 묶음으로. 오류는 입력에 `aria-describedby`로 잇는다. */
export function Field({
  id,
  label,
  helper,
  error,
  children,
}: {
  id: string;
  label: string;
  helper?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {helper && (
        <p id={`${id}-helper`} className="text-sm text-muted">
          {helper}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function describedBy(id: string, helper: boolean, error: boolean) {
  const ids = [helper ? `${id}-helper` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}
