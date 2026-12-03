'use client';

import { useId, useState } from 'react';

import Link from 'next/link';

import { SectionError } from '@/components/admin/SectionError';
import { backClass, inputClass, wrapClass } from '@/components/admin/meetups/MeetupShared';
import { adminButtonClass } from '@/components/admin/styles';
import { inquiryKeys, useAdminInquiry } from '@/hooks/use-admin-inquiries';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { ADMIN_TODO_KEY } from '@/hooks/use-admin-todo';
import { adminInquiryApi } from '@/lib/admin-inquiry-api';
import { isNotFound } from '@/lib/api-error';
import { formatDateTime } from '@/lib/kst';
import type { InquiryAdminResponse } from '@/types/api/inquiry';

function InquiryMissing() {
  return (
    <div className={wrapClass}>
      <h1 className="text-2xl font-extrabold tracking-tight">문의를 찾을 수 없어요</h1>
      <p className="text-muted">주소가 잘못됐거나 없는 문의예요.</p>
      <Link href="/admin/inquiries" className={backClass}>
        문의 목록으로
      </Link>
    </div>
  );
}

function Answer({ inquiry }: { inquiry: InquiryAdminResponse }) {
  const id = useId();
  const [text, setText] = useState(inquiry.answer ?? '');
  const trimmed = text.trim();
  const editing = inquiry.status === 'ANSWERED';
  // 답한 뒤에도 이 화면에 머무르니, 다시 받은 문의가 ANSWERED가 되면 고치기 문구로 바뀐다.
  const answer = useAdminMutation(
    (value: string) => adminInquiryApi.answer(inquiry.id, value),
    // 상세는 아래 awaitInvalidate가 받으니 목록만 더한다(상세 키를 포함하면 두 번 받는다).
    [inquiryKeys.lists(), ADMIN_TODO_KEY],
    {
      success: '답변을 보냈어요',
      awaitInvalidate: [inquiryKeys.detail(inquiry.id)],
      onSuccess: (_saved, value) => setText(value),
    },
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (answer.isPending || !trimmed) {
      return;
    }
    answer.mutate(trimmed);
  }

  return (
    <div className={wrapClass}>
      <Link href="/admin/inquiries" className={backClass}>
        문의 목록으로
      </Link>
      <h1 tabIndex={-1} className="text-2xl font-extrabold tracking-tight focus:outline-none">
        문의 답변
      </h1>

      <section className="flex flex-col gap-2 rounded-xl bg-surface p-5">
        <h2 className="text-lg font-bold">{inquiry.title}</h2>
        <p className="text-sm text-muted">
          {`${inquiry.nickname ?? '탈퇴한 회원'}, ${formatDateTime(inquiry.createdAt)}`}
        </p>
        <p className="whitespace-pre-wrap">{inquiry.body}</p>
      </section>

      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-answer`} className="text-sm font-semibold">
            답변
          </label>
          <textarea
            id={`${id}-answer`}
            rows={8}
            maxLength={2000}
            value={text}
            disabled={answer.isPending}
            aria-describedby={`${id}-helper`}
            onChange={(event) => setText(event.target.value)}
            className={inputClass}
          />
          <p id={`${id}-helper`} className="text-sm text-muted">
            {editing
              ? '답변을 고쳐도 알림은 다시 가지 않아요.'
              : '보내면 문의한 사람에게 알림이 가요.'}
          </p>
        </div>
        <button
          type="submit"
          disabled={!trimmed}
          aria-disabled={answer.isPending || undefined}
          className={`${adminButtonClass} self-start`}
        >
          {editing ? '답변 고치기' : '답변 보내기'}
        </button>
      </form>
    </div>
  );
}

function LoadInquiry({ id }: { id: number }) {
  const query = useAdminInquiry(id);
  if (isNotFound(query.error)) {
    return <InquiryMissing />;
  }
  if (!query.data) {
    return (
      <div className={wrapClass}>
        <h1 className="text-2xl font-extrabold tracking-tight">문의 답변</h1>
        {query.isError ? (
          <SectionError
            title="문의를 불러오지 못했어요"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <p role="status" className="text-sm text-muted">
            불러오는 중…
          </p>
        )}
      </div>
    );
  }
  return <Answer key={query.data.id} inquiry={query.data} />;
}

/** 문의 한 건과 답변. `inquiryId`가 null이면 잘못된 주소다. */
export function InquiryDetail({ inquiryId }: { inquiryId: number | null }) {
  return inquiryId === null ? <InquiryMissing /> : <LoadInquiry id={inquiryId} />;
}
