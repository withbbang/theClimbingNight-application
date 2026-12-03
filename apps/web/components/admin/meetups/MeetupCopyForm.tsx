'use client';

import { useState } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { SectionError } from '@/components/admin/SectionError';
import { MeetupMissing, backClass, wrapClass } from '@/components/admin/meetups/MeetupShared';
import { ScheduleFields } from '@/components/admin/meetups/ScheduleFields';
import { adminButtonClass } from '@/components/admin/styles';
import { ADMIN_MEETUPS_KEY, useAdminMeetup } from '@/hooks/use-admin-meetups';
import { ADMIN_TODO_KEY } from '@/hooks/use-admin-todo';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { isNotFound } from '@/lib/api-error';
import { createErrorMessage } from '@/lib/error-message';
import { addDays, kstToIso, todayKst } from '@/lib/kst';
import { scheduleErrors, scheduleToIso, toSchedule, type Schedule } from '@/lib/meetup-form';
import type { MeetupCopyRequest, MeetupResponse } from '@/types/api/meetup';

/** 한 주 뒤 같은 시각. 이미 지났으면 오늘, 오늘 그 시각도 지났으면 다음 날. */
function nextSchedule(meetup: MeetupResponse): Schedule {
  const schedule = toSchedule(meetup.startsAt, meetup.endsAt);
  const nextWeek = addDays(schedule.date, 7);
  const today = todayKst();
  if (nextWeek >= today) {
    return { ...schedule, date: nextWeek };
  }
  const startedToday = Date.parse(kstToIso(today, schedule.startTime)) <= Date.now();
  return { ...schedule, date: startedToday ? addDays(today, 1) : today };
}

function CopyFields({ meetup }: { meetup: MeetupResponse }) {
  const router = useRouter();
  const [schedule, setSchedule] = useState(() => nextSchedule(meetup));
  const [tried, setTried] = useState(false);
  const copy = useAdminMutation(
    (body: MeetupCopyRequest) => adminMeetupApi.copy(meetup.id, body),
    [ADMIN_MEETUPS_KEY, ADMIN_TODO_KEY],
    {
      errorMessage: createErrorMessage,
      onSuccess: (created) => router.push(`/admin/meetups/${created.id}`),
    },
  );

  // 성공한 뒤 이동하기 전에 다시 누르면 하나 더 만들어진다.
  const pending = copy.isPending || copy.isSuccess;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setTried(true);
    const body = scheduleToIso(schedule);
    if (body) {
      copy.mutate(body);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <p className="text-lg font-bold">{meetup.title}</p>
        <p className="text-muted">제목, 장소, 정원, 설명은 그대로 두고 날짜만 새로 골라요.</p>
      </div>
      <ScheduleFields
        dateOnly
        value={schedule}
        onChange={(over) => setSchedule((old) => ({ ...old, ...over }))}
        errors={tried ? scheduleErrors(schedule) : {}}
        disabled={pending}
      />
      <button type="submit" aria-disabled={pending || undefined} className={adminButtonClass}>
        이 날짜로 열기
      </button>
    </form>
  );
}

/** 지난 벙과 같은 내용으로 날짜만 바꿔 연다. `meetupId`가 null이면 잘못된 주소다. */
export function MeetupCopyForm({ meetupId }: { meetupId: number | null }) {
  const query = useAdminMeetup(meetupId);

  if (meetupId === null || isNotFound(query.error)) {
    return <MeetupMissing />;
  }
  if (!query.data) {
    return (
      <div className={wrapClass}>
        <h1 className="text-2xl font-extrabold tracking-tight">벙 복제</h1>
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
      <Link href={`/admin/meetups/${meetupId}`} className={backClass}>
        벙으로
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight">벙 복제</h1>
      {meetup.capacity === null ? (
        <p className="rounded-2xl bg-surface p-6 text-muted">가져온 벙은 복제할 수 없어요.</p>
      ) : meetup.endsAt === null ? (
        <p className="rounded-2xl bg-surface p-6 text-muted">
          종료 시각이 없는 벙은 복제할 수 없어요.
        </p>
      ) : (
        <CopyFields meetup={meetup} />
      )}
    </div>
  );
}
