'use client';

import { useEffect, useId, useRef, useState } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { useQueryClient } from '@tanstack/react-query';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { SectionError } from '@/components/admin/SectionError';
import { Segmented } from '@/components/admin/Segmented';
import { Field, backClass, inputClass, wrapClass } from '@/components/admin/meetups/MeetupShared';
import { adminButtonClass, adminDangerButtonClass } from '@/components/admin/styles';
import { Markdown } from '@/components/notice/Markdown';
import {
  ADMIN_NOTICES_KEY,
  PUBLIC_NOTICES_KEY,
  noticeKeys,
  useAdminNotice,
} from '@/hooks/use-admin-notices';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminNoticeApi } from '@/lib/admin-notice-api';
import { isNotFound } from '@/lib/api-error';
import { createErrorMessage } from '@/lib/error-message';
import type { NoticeRequest, NoticeResponse } from '@/types/api/notice';

type Mode = 'write' | 'preview';

const MODES: { value: Mode; label: string }[] = [
  { value: 'write', label: '작성' },
  { value: 'preview', label: '미리보기' },
];

function NoticeMissing() {
  return (
    <div className={wrapClass}>
      <h1 className="text-2xl font-extrabold tracking-tight">공지를 찾을 수 없어요</h1>
      <p className="text-muted">지워졌거나 주소가 잘못됐어요.</p>
      <Link href="/admin/notices" className={backClass}>
        공지 목록으로
      </Link>
    </div>
  );
}

function Fields({
  notice,
  saving,
  locked,
  onSubmit,
}: {
  notice?: NoticeResponse;
  /** 저장 중. */
  saving: boolean;
  /** 삭제 중 등 저장하면 안 될 때. */
  locked: boolean;
  onSubmit: (body: NoticeRequest) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(notice?.title ?? '');
  const [body, setBody] = useState(notice?.body ?? '');
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [mode, setMode] = useState<Mode>('write');
  const request = { title: title.trim(), body, pinned };
  const empty = !request.title || !request.body.trim();
  const busy = saving || locked;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || empty) {
      return;
    }
    onSubmit(request);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {notice ? (
        <p className="text-sm text-muted">고쳐도 알림은 다시 가지 않아요.</p>
      ) : (
        <p className="text-sm text-muted">올리면 회원에게 알림이 가요.</p>
      )}
      <Field id={`${id}-title`} label="제목">
        <input
          id={`${id}-title`}
          type="text"
          maxLength={100}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          className={inputClass}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`${id}-body`} className="text-sm font-semibold">
            본문 (마크다운)
          </label>
          <Segmented label="본문 보기" options={MODES} value={mode} onChange={setMode} />
        </div>
        {mode === 'write' ? (
          <textarea
            id={`${id}-body`}
            rows={14}
            maxLength={10000}
            value={body}
            disabled={busy}
            onChange={(event) => setBody(event.target.value)}
            className={inputClass}
          />
        ) : (
          <div
            aria-label="본문 미리보기"
            role="region"
            className="min-h-40 rounded-xl border border-border/40 bg-background p-4"
          >
            {request.body.trim() ? (
              <Markdown>{request.body}</Markdown>
            ) : (
              <p className="text-sm text-muted">본문을 쓰면 여기에 보여요.</p>
            )}
          </div>
        )}
      </div>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          checked={pinned}
          disabled={busy}
          onChange={(event) => setPinned(event.target.checked)}
          className="size-5 accent-[var(--accent)]"
        />
        맨 위에 고정
      </label>
      {/* 처리 중에도 초점이 빠지지 않게 aria-disabled. 다시 누르는 것은 submit이 막는다. */}
      <button
        type="submit"
        disabled={empty}
        aria-disabled={busy || undefined}
        className={`${adminButtonClass} self-start`}
      >
        {notice ? '저장' : '올리기'}
      </button>
    </form>
  );
}

function CreateNotice() {
  const router = useRouter();
  const create = useAdminMutation(
    (body: NoticeRequest) => adminNoticeApi.create(body),
    [ADMIN_NOTICES_KEY, PUBLIC_NOTICES_KEY],
    {
      errorMessage: createErrorMessage,
      onSuccess: (created) => router.push(`/admin/notices/${created.id}`),
    },
  );
  return (
    <div className={wrapClass}>
      <Link href="/admin/notices" className={backClass}>
        공지 목록으로
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight">새 공지</h1>
      <Fields
        saving={create.isPending || create.isSuccess}
        locked={false}
        onSubmit={(body) => create.mutate(body)}
      />
    </div>
  );
}

function EditNotice({ notice, onDeleted }: { notice: NoticeResponse; onDeleted: () => void }) {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState(false);
  const save = useAdminMutation(
    (body: NoticeRequest) => adminNoticeApi.update(notice.id, body),
    [ADMIN_NOTICES_KEY, PUBLIC_NOTICES_KEY],
    { success: '공지를 저장했어요' },
  );
  // 지운 공지의 상세는 다시 받으면 404라 목록만 다시 받고, 상세는 이동한 뒤에 버린다(`LoadNotice`).
  const remove = useAdminMutation(
    () => adminNoticeApi.remove(notice.id),
    [noticeKeys.lists(), PUBLIC_NOTICES_KEY],
    {
      success: '공지를 지웠어요',
      onSuccess: () => {
        onDeleted();
        router.replace('/admin/notices');
      },
    },
  );

  return (
    <div className={wrapClass}>
      <Link href="/admin/notices" className={backClass}>
        공지 목록으로
      </Link>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl font-extrabold tracking-tight focus:outline-none"
      >
        공지 수정
      </h1>
      <Fields
        key={notice.id}
        notice={notice}
        saving={save.isPending}
        locked={remove.isPending || remove.isSuccess}
        onSubmit={(body) => save.mutate(body)}
      />
      <div className="border-t border-border/20 pt-5">
        <button
          type="button"
          aria-disabled={save.isPending || remove.isPending || remove.isSuccess || undefined}
          onClick={() => {
            if (!save.isPending && !remove.isPending && !remove.isSuccess) {
              setAsking(true);
            }
          }}
          className={adminDangerButtonClass}
        >
          삭제
        </button>
      </div>

      <ConfirmDialog
        open={asking}
        title="공지를 지울까요?"
        description={`${notice.title} — 지운 공지는 되돌릴 수 없어요.`}
        confirmLabel="공지 삭제 확정"
        tone="danger"
        pending={remove.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={() => remove.mutate(undefined, { onSettled: () => setAsking(false) })}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

function LoadNotice({ id }: { id: number }) {
  const client = useQueryClient();
  const [deleted, setDeleted] = useState(false);
  const deletedRef = useRef(false);
  const query = useAdminNotice(id, !deleted);

  // 지운 뒤 상세를 다시 받으면 404 화면이 비치니 받기를 멈추고, 화면이 사라진 뒤에 캐시를 버린다.
  useEffect(
    () => () => {
      if (deletedRef.current) {
        client.removeQueries({ queryKey: noticeKeys.detail(id) });
      }
    },
    [client, id],
  );
  const markDeleted = () => {
    deletedRef.current = true;
    setDeleted(true);
    void client.cancelQueries({ queryKey: noticeKeys.detail(id) });
  };

  if (isNotFound(query.error)) {
    return <NoticeMissing />;
  }
  if (!query.data) {
    return (
      <div className={wrapClass}>
        <h1 className="text-2xl font-extrabold tracking-tight">공지 수정</h1>
        {query.isError ? (
          <SectionError
            title="공지를 불러오지 못했어요"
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
  return <EditNotice notice={query.data} onDeleted={markDeleted} />;
}

/** 공지 작성(`noticeId` 생략)과 수정·삭제. `noticeId`가 null이면 잘못된 주소다. */
export function NoticeEditor({ noticeId }: { noticeId?: number | null }) {
  if (noticeId === undefined) {
    return <CreateNotice />;
  }
  if (noticeId === null) {
    return <NoticeMissing />;
  }
  return <LoadNotice id={noticeId} />;
}
