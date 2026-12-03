'use client';

import { useRef, useState, type ReactNode } from 'react';

import Link from 'next/link';

import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ApplicationTable } from '@/components/admin/meetups/ApplicationTable';
import { MeetupMissing, backClass } from '@/components/admin/meetups/MeetupShared';
import { SectionError } from '@/components/admin/SectionError';
import {
  adminButtonClass,
  adminDangerButtonClass,
  adminGhostButtonClass,
} from '@/components/admin/styles';
import { useNowAtBoundaries } from '@/hooks/use-now-at-boundaries';
import { useMeetupWrite } from '@/hooks/use-admin-meetup';
import { useAdminMeetup } from '@/hooks/use-admin-meetups';
import { adminMeetupApi } from '@/lib/admin-meetup-api';
import { isNotFound } from '@/lib/api-error';
import { formatDateTime } from '@/lib/kst';
import { STAGE_LABEL, meetupStage, stageBoundaries, type MeetupStage } from '@/lib/meetup-stage';
import type { MeetupDetailResponse } from '@/types/api/meetup';

const wrap = 'mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12';
const headingClass = 'text-2xl font-extrabold tracking-tight focus:outline-none';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

interface MeetupDetailProps {
  /** null이면 잘못된 주소다. */
  meetupId: number | null;
  /** 단계 판정 기준 시각. 테스트가 고정한다. */
  now?: Date;
}

/** 벙 정보와 단계별 작업(수정·복제·취소), 그 아래 신청자 표. */
export function MeetupDetail({ meetupId, now }: MeetupDetailProps) {
  if (meetupId === null) {
    return <MeetupMissing />;
  }
  return <Detail id={meetupId} now={now} />;
}

function Detail({ id, now }: { id: number; now?: Date }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const query = useAdminMeetup(id);
  // 시작·종료 시각이 지나면 수정·취소 같은 단계별 작업이 바뀌니 그때 다시 그린다.
  const liveNow = useNowAtBoundaries(query.data ? stageBoundaries(query.data.meetup) : []);

  if (isNotFound(query.error)) {
    return <MeetupMissing />;
  }
  if (!query.data) {
    return (
      <div className={wrap}>
        <Link href="/admin/meetups" className={backClass}>
          벙 목록으로
        </Link>
        <h1 className={headingClass}>벙</h1>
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

  // 다시 받을 때마다(쓰기 뒤 포함)와 단계 경계마다 지금 시각으로 단계를 다시 정한다.
  const stage = meetupStage(query.data.meetup, now ? now.getTime() : liveNow);
  const focusHeading = () => headingRef.current;

  return (
    <div className={wrap}>
      <Link href="/admin/meetups" className={backClass}>
        벙 목록으로
      </Link>
      <Summary detail={query.data} stage={stage} headingRef={headingRef} />
      <ApplicationTable meetupId={id} stage={stage} returnFocus={focusHeading} />
    </div>
  );
}

function Summary({
  detail,
  stage,
  headingRef,
}: {
  detail: MeetupDetailResponse;
  stage: MeetupStage;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const { meetup, confirmedCount, waitlistCount } = detail;
  const [asking, setAsking] = useState(false);
  const cancel = useMeetupWrite(meetup.id, () => adminMeetupApi.cancel(meetup.id), {
    success: '벙을 취소했어요',
  });

  const canEdit = stage === 'UPCOMING';
  const canCancel = stage === 'UPCOMING' || stage === 'ONGOING';
  // 가져온 벙은 정원이 없어 복제할 수 없다.
  const canCopy = meetup.capacity !== null;
  const base = `/admin/meetups/${meetup.id}`;

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          {stage !== 'UPCOMING' && (
            <span
              className={`hold inline-block self-start border border-border/40 px-2 py-0.5 text-xs font-semibold ${
                stage === 'CANCELED' ? 'text-danger' : ''
              }`}
            >
              {STAGE_LABEL[stage]}
            </span>
          )}
          <h1 ref={headingRef} tabIndex={-1} className={headingClass}>
            {meetup.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Link href={`${base}/edit`} className={adminButtonClass}>
              수정
            </Link>
          )}
          {canCopy && (
            <Link href={`${base}/copy`} className={adminGhostButtonClass}>
              복제
            </Link>
          )}
          {canCancel && (
            <button
              type="button"
              className={adminDangerButtonClass}
              onClick={() => setAsking(true)}
            >
              벙 취소
            </button>
          )}
        </div>
      </div>

      <dl className="grid gap-4 rounded-2xl bg-surface p-6 sm:grid-cols-2 lg:grid-cols-3">
        <Info label="일시">
          <span className="tabular-nums">
            {formatDateTime(meetup.startsAt)}
            {meetup.endsAt && ` ~ ${formatDateTime(meetup.endsAt)}`}
          </span>
        </Info>
        <Info label="장소">{meetup.placeName ?? <span className="text-muted">—</span>}</Info>
        <Info label="정원">
          <span className="tabular-nums">
            {meetup.capacity === null ? '정원 없음' : `${meetup.capacity}명`} · 확정{' '}
            {confirmedCount}명{waitlistCount > 0 && ` · 대기 ${waitlistCount}명`}
          </span>
        </Info>
        <Info label="늦은 취소 기준">시작 {meetup.lateCancelHours}시간 전</Info>
        <Info label="신청자 명단">
          {meetup.participantsVisible ? '공개' : '비공개 (동호회원에게는 인원만 보여요)'}
        </Info>
        {meetup.canceledAt && (
          <Info label="취소한 때">
            <span className="tabular-nums">{formatDateTime(meetup.canceledAt)}</span>
          </Info>
        )}
        <div className="flex flex-col gap-0.5 sm:col-span-2 lg:col-span-3">
          <dt className="text-xs font-semibold text-muted">설명</dt>
          {/* 마크다운이 아니라 일반 텍스트. 줄바꿈만 살린다. */}
          <dd className="whitespace-pre-wrap">
            {meetup.description ?? <span className="text-muted">없음</span>}
          </dd>
        </div>
      </dl>

      <ConfirmDialog
        open={asking}
        title="벙을 취소할까요?"
        description={`${meetup.title} — 신청한 사람 모두에게 취소 알림이 가고 되돌릴 수 없어요.`}
        confirmLabel="벙 취소 확정"
        tone="danger"
        pending={cancel.isPending}
        returnFocus={() => headingRef.current}
        onConfirm={() => cancel.mutate(undefined, { onSettled: () => setAsking(false) })}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}
