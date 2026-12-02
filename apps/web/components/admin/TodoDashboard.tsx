'use client';

import Link from 'next/link';

import type { UseQueryResult } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';

import { adminGhostButtonClass } from '@/components/admin/styles';
import { QueryState } from '@/components/ui/QueryState';
import { useAdminTodo } from '@/hooks/use-admin-todo';
import { errorMessage } from '@/lib/error-message';
import { formatDateTime } from '@/lib/kst';

/** 건수가 바뀌면 이전 숫자가 위로 빠지고 새 숫자가 아래에서 올라온다. */
function CountBadge({ value }: { value: number }) {
  return (
    <span className="hold bg-accent text-on-accent relative grid h-16 min-w-20 place-items-center overflow-hidden px-4 text-3xl font-extrabold tabular-nums">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -18, opacity: 0 }}
          transition={{ duration: 0.22 }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

interface CountCardProps {
  href: string;
  title: string;
  query: Pick<UseQueryResult<number>, 'data' | 'isError' | 'error' | 'refetch'>;
}

function CountCard({ href, title, query }: CountCardProps) {
  const cardClass =
    'flex min-h-32 flex-col justify-between gap-4 rounded-2xl bg-surface/60 p-5 dark:bg-surface';
  if (query.data === undefined) {
    return (
      <div className={cardClass}>
        <h2 className="text-sm font-semibold">{title}</h2>
        {query.isError ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-danger text-sm">{errorMessage(query.error)}</p>
            <button
              type="button"
              className={adminGhostButtonClass}
              onClick={() => void query.refetch()}
            >
              다시 시도
            </button>
          </div>
        ) : (
          <p role="status" className="text-muted text-sm">
            불러오는 중
          </p>
        )}
      </div>
    );
  }
  return (
    <Link
      href={href}
      className={`${cardClass} press hover:bg-surface focus-visible:outline-2 dark:hover:bg-hold-off`}
    >
      <h2 className="text-sm font-semibold">{title}</h2>
      {query.data > 0 ? (
        <CountBadge value={query.data} />
      ) : (
        <p className="text-muted text-lg font-semibold">없어요</p>
      )}
    </Link>
  );
}

/** 운영진이 열자마자 보는 화면. 처리할 건수와 출석을 보정할 최근 벙. */
export function TodoDashboard() {
  const { pending, openInquiries, reportTargets, recentMeetups } = useAdminTodo();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 p-8 lg:p-12">
      <h1 className="text-2xl font-extrabold tracking-tight">처리할 일</h1>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <CountCard href="/admin/requests" title="승인 대기" query={pending} />
        <CountCard href="/admin/inquiries" title="답하지 않은 문의" query={openInquiries} />
        <CountCard href="/admin/reports" title="신고" query={reportTargets} />
      </div>

      <section aria-labelledby="recent-meetups" className="flex flex-col gap-3">
        <h2 id="recent-meetups" className="text-lg font-bold">
          최근 끝난 벙
        </h2>
        <QueryState query={recentMeetups}>
          {(meetups) =>
            meetups.length === 0 ? (
              <p className="text-muted">지난 7일 동안 끝난 벙이 없어요</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {meetups.map((meetup, index) => (
                  <motion.li
                    key={meetup.id}
                    initial={{ y: 8, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: index * 0.04, duration: 0.2 }}
                  >
                    <Link
                      href={`/admin/meetups/${meetup.id}`}
                      className="press flex min-h-14 items-center justify-between gap-4 rounded-xl bg-surface/60 px-5 py-3 hover:bg-surface dark:bg-surface dark:hover:bg-hold-off"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{meetup.title}</span>
                        <span className="text-muted block text-sm tabular-nums">
                          {formatDateTime(meetup.endsAt ?? meetup.startsAt)}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold">참석 보정</span>
                    </Link>
                  </motion.li>
                ))}
              </ul>
            )
          }
        </QueryState>
      </section>
    </div>
  );
}
