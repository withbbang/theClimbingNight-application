'use client';

import { useId, useState } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { SectionError } from '@/components/admin/SectionError';
import {
  Field,
  MeetupMissing,
  backClass,
  describedBy,
  inputClass,
  wrapClass,
} from '@/components/admin/meetups/MeetupShared';
import { ScheduleFields } from '@/components/admin/meetups/ScheduleFields';
import { adminButtonClass } from '@/components/admin/styles';
import { ADMIN_MEETUPS_KEY, meetupKeys, useAdminMeetup } from '@/hooks/use-admin-meetups';
import { ADMIN_TODO_KEY } from '@/hooks/use-admin-todo';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { isNotFound } from '@/lib/api-error';
import { createErrorMessage } from '@/lib/error-message';
import { todayKst } from '@/lib/kst';
import { meetupStage } from '@/lib/meetup-stage';
import {
  toSchedule,
  toWriteRequest,
  validateMeetupForm,
  type MeetupFormValues,
} from '@/lib/meetup-form';
import type { MeetupResponse, MeetupWriteRequest } from '@/types/api/meetup';

const INVALIDATE = [ADMIN_MEETUPS_KEY, ADMIN_TODO_KEY];

function newValues(): MeetupFormValues {
  return {
    title: '',
    placeName: '',
    date: todayKst(),
    startTime: '',
    endTime: '',
    capacity: '',
    lateCancelHours: '24',
    participantsVisible: true,
    description: '',
  };
}

function editValues(meetup: MeetupResponse): MeetupFormValues {
  return {
    ...toSchedule(meetup.startsAt, meetup.endsAt),
    title: meetup.title,
    placeName: meetup.placeName ?? '',
    capacity: meetup.capacity === null ? '' : String(meetup.capacity),
    lateCancelHours: String(meetup.lateCancelHours),
    participantsVisible: meetup.participantsVisible,
    description: meetup.description ?? '',
  };
}

function Fields({
  initial,
  submitLabel,
  pending,
  onSubmit,
}: {
  initial: MeetupFormValues;
  submitLabel: string;
  pending: boolean;
  onSubmit: (body: MeetupWriteRequest) => void;
}) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const [tried, setTried] = useState(false);
  const errors = tried ? validateMeetupForm(values) : {};
  const change = (over: Partial<MeetupFormValues>) => setValues((old) => ({ ...old, ...over }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setTried(true);
    if (Object.keys(validateMeetupForm(values)).length === 0) {
      onSubmit(toWriteRequest(values));
    }
  }

  const text = (name: 'title' | 'placeName' | 'capacity' | 'lateCancelHours', max?: number) => ({
    id: `${id}-${name}`,
    value: values[name],
    maxLength: max,
    disabled: pending,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': describedBy(`${id}-${name}`, false, !!errors[name]),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      change({ [name]: event.target.value }),
    className: inputClass,
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Field id={`${id}-title`} label="제목" error={errors.title}>
        <input type="text" {...text('title', 100)} />
      </Field>
      <Field id={`${id}-placeName`} label="장소" error={errors.placeName}>
        <input type="text" {...text('placeName', 100)} />
      </Field>
      <ScheduleFields value={values} onChange={change} errors={errors} disabled={pending} />
      <Field id={`${id}-capacity`} label="정원" error={errors.capacity}>
        <input type="text" inputMode="numeric" {...text('capacity', 3)} />
      </Field>
      <Field
        id={`${id}-lateCancelHours`}
        label="늦은 취소 기준 (시작 몇 시간 전)"
        error={errors.lateCancelHours}
      >
        <input type="text" inputMode="numeric" {...text('lateCancelHours', 3)} />
      </Field>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            checked={values.participantsVisible}
            disabled={pending}
            aria-describedby={`${id}-visible-helper`}
            onChange={(event) => change({ participantsVisible: event.target.checked })}
            className="size-5 accent-[var(--accent)]"
          />
          신청자 명단 공개
        </label>
        <p id={`${id}-visible-helper`} className="text-sm text-muted">
          끄면 동호회원에게는 인원만 보여요.
        </p>
      </div>
      <Field id={`${id}-description`} label="설명 (선택)">
        <textarea
          id={`${id}-description`}
          rows={6}
          maxLength={5000}
          value={values.description}
          disabled={pending}
          onChange={(event) => change({ description: event.target.value })}
          className={inputClass}
        />
      </Field>
      {/* 처리 중에도 초점이 빠지지 않게 aria-disabled. 다시 누르는 것은 submit이 막는다. */}
      <button type="submit" aria-disabled={pending || undefined} className={adminButtonClass}>
        {submitLabel}
      </button>
    </form>
  );
}

function CreateForm() {
  const router = useRouter();
  const create = useAdminMutation(
    (body: MeetupWriteRequest) => adminMeetupApi.create(body),
    INVALIDATE,
    {
      errorMessage: createErrorMessage,
      onSuccess: (created) => router.push(`/admin/meetups/${created.id}`),
    },
  );
  return (
    <div className={wrapClass}>
      <Link href="/admin/meetups" className={backClass}>
        벙 목록으로
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight">새 벙</h1>
      <Fields
        initial={newValues()}
        submitLabel="벙 열기"
        pending={create.isPending || create.isSuccess}
        onSubmit={(body) => create.mutate(body)}
      />
    </div>
  );
}

function EditForm({ id }: { id: number }) {
  const router = useRouter();
  const query = useAdminMeetup(id);
  const update = useAdminMutation(
    (body: MeetupWriteRequest) => adminMeetupApi.update(id, body),
    INVALIDATE,
    {
      // 상세가 새 값을 받은 뒤 이동해 옛 값이 잠깐 보이지 않게 한다.
      awaitInvalidate: [meetupKeys.detail(id)],
      onSuccess: () => router.push(`/admin/meetups/${id}`),
    },
  );

  if (isNotFound(query.error)) {
    return <MeetupMissing />;
  }
  if (!query.data) {
    return (
      <div className={wrapClass}>
        <h1 className="text-2xl font-extrabold tracking-tight">벙 수정</h1>
        {query.isError ? (
          <SectionError
            title="벙을 불러오지 못했어요"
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

  const { meetup } = query.data;
  return (
    <div className={wrapClass}>
      <Link href={`/admin/meetups/${id}`} className={backClass}>
        벙으로
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight">벙 수정</h1>
      {meetupStage(meetup) === 'UPCOMING' ? (
        <Fields
          initial={editValues(meetup)}
          submitLabel="저장"
          pending={update.isPending || update.isSuccess}
          onSubmit={(body) => update.mutate(body)}
        />
      ) : (
        <p className="rounded-2xl bg-surface p-6 text-muted">
          {meetup.status === 'CANCELED'
            ? '취소된 벙은 고칠 수 없어요.'
            : '시작했거나 끝난 벙은 고칠 수 없어요.'}
        </p>
      )}
    </div>
  );
}

/** 벙 개설(`meetupId` 생략)과 수정. `meetupId`가 null이면 잘못된 주소다. */
export function MeetupForm({ meetupId }: { meetupId?: number | null }) {
  if (meetupId === undefined) {
    return <CreateForm />;
  }
  if (meetupId === null) {
    return <MeetupMissing />;
  }
  return <EditForm id={meetupId} />;
}
