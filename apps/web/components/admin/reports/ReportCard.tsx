'use client';

import { motion } from 'motion/react';

import { adminButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import {
  reasonSummary,
  reportActions,
  SHOWN_DETAILS,
  TARGET_STATUS_LABEL,
  TARGET_TYPE_LABEL,
  targetName,
  type ReportActionSpec,
} from '@/lib/report-actions';
import { formatDateTime } from '@/lib/kst';
import type { DmAdminMessageResponse, DmSenderResponse, DmSystemResponse } from '@/types/api/dm';
import type { ReportTargetAction, ReportTargetResponse } from '@/types/api/moderation';

// 문구 출처: apps/mobile/components/admin/ReportTargetRow.tsx, DmReportContext.tsx, apps/mobile/lib/dm-messages.ts

const WITHDRAWN = '탈퇴한 사용자';
const THUMB = 'size-16 shrink-0 rounded-lg bg-hold-off object-cover';

const senderName = (sender: DmSenderResponse | null) => sender?.nickname ?? WITHDRAWN;

function systemText(system: DmSystemResponse): string {
  const actor = senderName(system.actor);
  switch (system.kind) {
    case 'CREATED':
      return `${actor}님이 대화방을 만들었어요`;
    case 'INVITED':
      return `${actor}님이 ${system.targets.map(senderName).join(', ')}님을 초대했어요`;
    case 'LEFT':
      return `${actor}님이 나갔어요`;
    case 'RENAMED':
      return system.title
        ? `${actor}님이 방 이름을 '${system.title}'(으)로 바꿨어요`
        : `${actor}님이 방 이름을 지웠어요`;
  }
}

function dmStatusText(message: DmAdminMessageResponse): string | null {
  if (message.deleted) {
    return '삭제된 메시지예요';
  }
  if (message.status === 'HIDDEN_PENDING') {
    return '운영진 확인 중인 메시지예요';
  }
  return message.status === 'HIDDEN' ? '운영진이 가린 메시지예요' : null;
}

/**
 * R2 주소라 `next/image` 도메인 설정이 필요하다. 설정하지 않았으니 `<img>`를 쓴다.
 * 격리본·DM 사진은 5분짜리 presigned 주소라 lazy로 늦게 받으면 만료되니 `presigned`로 바로 받는다.
 */
function Thumb({ src, alt, presigned = false }: { src: string; alt: string; presigned?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- R2 도메인을 next/image에 설정하지 않았다
    <img
      src={src}
      alt={alt}
      width={64}
      height={64}
      loading={presigned ? 'eager' : 'lazy'}
      className={THUMB}
    />
  );
}

function Photos({
  urls,
  name,
  presigned = false,
}: {
  urls: string[];
  name: string;
  presigned?: boolean;
}) {
  return (
    <ul className="flex gap-2 overflow-x-auto" aria-label={`${name} 사진`}>
      {urls.map((url, index) => (
        <li key={url} className="shrink-0">
          <Thumb src={url} alt={`${name} 사진 ${index + 1}`} presigned={presigned} />
        </li>
      ))}
    </ul>
  );
}

function DmLine({ message, reported }: { message: DmAdminMessageResponse; reported: boolean }) {
  const status = dmStatusText(message);
  const text =
    message.type === 'SYSTEM' && message.system
      ? systemText(message.system)
      : (message.body ?? (message.type === 'IMAGE' && !message.image ? '사진을 보냈어요' : ''));
  return (
    <li
      aria-current={reported ? 'true' : undefined}
      className={`flex flex-col gap-0.5 ${
        reported ? 'border-accent border-l-4 pl-3' : 'bg-hold-off/50 rounded-lg px-3 py-2 text-sm'
      }`}
    >
      <span className="text-muted text-xs">
        {`${senderName(message.sender)} · ${formatDateTime(message.createdAt)}`}
      </span>
      {reported && <span className="sr-only">신고된 메시지</span>}
      {status && <span className="text-danger text-xs">{status}</span>}
      {text && (
        <span className={`whitespace-pre-wrap ${reported ? 'font-semibold' : ''}`}>{text}</span>
      )}
      {message.image && (
        <a
          href={message.image.largeUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`${senderName(message.sender)}의 사진 크게 보기`}
          className="mt-1 self-start"
        >
          <Thumb
            src={message.image.smallUrl}
            alt={`${senderName(message.sender)}가 보낸 사진`}
            presigned
          />
        </a>
      )}
    </li>
  );
}

function DmContext({ dm }: { dm: NonNullable<ReportTargetResponse['dmMessage']> }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted text-xs">{dm.roomType === 'DIRECT' ? '1:1' : '단체방'}</p>
      <ul aria-label="신고된 메시지와 앞뒤 대화" className="flex flex-col gap-2">
        {dm.before.map((message) => (
          <DmLine key={message.id} message={message} reported={false} />
        ))}
        <DmLine message={dm.message} reported />
        {dm.after.map((message) => (
          <DmLine key={message.id} message={message} reported={false} />
        ))}
      </ul>
    </div>
  );
}

function Content({ target, name }: { target: ReportTargetResponse; name: string }) {
  const { post, comment } = target;
  // 숨긴 글은 공개본이 격리돼 있으니 격리본을 본다. 댓글은 원 게시물 첫 사진만 맥락으로 보인다.
  const postUrls = post?.media.flatMap((m) => (m.thumbnailUrl ? [m.thumbnailUrl] : [])) ?? [];

  if (target.targetType === 'USER') {
    return (
      <div className="flex items-center gap-4">
        {target.userProfileImageUrl && (
          <Thumb
            src={target.userProfileImageUrl}
            alt={`${target.userNickname ?? '탈퇴한 회원'} 프로필 사진`}
          />
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-semibold">{target.userNickname ?? '탈퇴한 회원'}</p>
          {target.userBio && <p className="whitespace-pre-wrap">{target.userBio}</p>}
        </div>
      </div>
    );
  }
  if (target.targetType === 'DM_MESSAGE') {
    return target.dmMessage ? <DmContext dm={target.dmMessage} /> : null;
  }
  if (target.targetType === 'COMMENT') {
    if (!comment && !post) {
      return null;
    }
    return (
      <div className="flex flex-col gap-2">
        {comment && <p className="text-sm font-semibold">{comment.author.nickname}</p>}
        {postUrls.length > 0 && <Photos urls={postUrls.slice(0, 1)} name={name} />}
        {comment && <p className="whitespace-pre-wrap">{comment.body}</p>}
      </div>
    );
  }
  if (!post) {
    return null;
  }
  const urls = target.quarantineUrls.length > 0 ? target.quarantineUrls : postUrls;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{post.author.nickname}</p>
      {urls.length > 0 && (
        <Photos urls={urls} name={name} presigned={target.quarantineUrls.length > 0} />
      )}
      {post.body && <p className="whitespace-pre-wrap">{post.body}</p>}
    </div>
  );
}

interface ReportCardProps {
  target: ReportTargetResponse;
  /** 이 카드에 보내는 중인 조치. 있으면 이 카드의 버튼을 막는다. */
  sending: ReportTargetAction | null;
  onAct: (spec: ReportActionSpec) => void;
}

/** 신고가 들어온 대상 하나. 무엇이 왜 신고됐는지 보이고 숨김·복원·기각을 고른다. */
export function ReportCard({ target, sending, onAct }: ReportCardProps) {
  const name = targetName(target);
  const more = target.details.length - SHOWN_DETAILS;

  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      aria-label={name}
      className={`flex flex-col gap-4 rounded-2xl bg-surface p-5 ${
        target.cleanupFailed ? 'border-danger border-2' : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="border-border rounded-full border px-2.5 py-0.5 text-xs font-semibold">
          {TARGET_TYPE_LABEL[target.targetType]}
        </span>
        <span className="text-muted">
          {TARGET_STATUS_LABEL[target.targetStatus] ?? target.targetStatus}
        </span>
        <span className="text-muted ml-auto tabular-nums">
          {formatDateTime(target.lastReportedAt)}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold">{`신고 ${target.reportCount}건`}</h2>
        <p className="text-sm font-medium">{reasonSummary(target.reasons)}</p>
      </div>

      {target.cleanupFailed && (
        <p role="alert" className="text-danger text-sm font-semibold">
          사진 정리에 실패했어요. 공개 사본이 남아 있을 수 있어요.
        </p>
      )}

      <Content target={target} name={name} />

      {target.details.length > 0 && (
        <ul className="border-accent flex flex-col gap-1 border-l-2 pl-3 text-sm">
          {target.details.slice(0, SHOWN_DETAILS).map((detail, index) => (
            <li key={index} className="whitespace-pre-wrap">
              {detail}
            </li>
          ))}
          {more > 0 && <li className="text-muted">{`외 ${more}건`}</li>}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {reportActions(target).map((spec) => (
          <button
            key={spec.action}
            type="button"
            aria-label={`${name} ${spec.label}`}
            aria-disabled={sending !== null}
            aria-busy={sending === spec.action}
            onClick={sending !== null ? undefined : () => onAct(spec)}
            className={spec.action === 'DISMISS' ? adminGhostButtonClass : adminButtonClass}
          >
            {spec.label}
          </button>
        ))}
      </div>
    </motion.li>
  );
}
