'use client';

import { useState } from 'react';

import Link from 'next/link';

import { DevicesIcon } from '@phosphor-icons/react/dist/csr/Devices';
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { motion } from 'motion/react';

import {
  useOpenInquiryCount,
  usePendingRequestCount,
  useReportTargetCount,
} from '@/hooks/use-admin-todo';
import type { UserResponse } from '@/types/api/user';

import { ConfirmDialog } from './ConfirmDialog';
import { ADMIN_NAV, isCurrent, type AdminNavItem } from './nav';

interface RailProps {
  me: UserResponse;
  pathname: string;
  /** 로그아웃 요청 중이면 버튼을 막는다. */
  pending: boolean;
  onLogout: () => void;
  onLogoutAll: () => void;
}

const railButtonClass =
  'flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-rail-muted hover:bg-rail-text/8 hover:text-rail-text aria-disabled:opacity-50 max-lg:justify-center';

// 두 자리를 넘으면 배지가 메뉴 글자를 밀어내니 줄여 보인다(읽는 이름에는 정확한 수).
const BADGE_MAX = 99;

/** 메뉴 옆 건수. 홀드 노랑 위 남색 글자라 레일 위에서도 대비가 크다. 0이거나 아직 모르면 없다. */
function NavBadge({ label, count }: { label: string; count: number | undefined }) {
  if (!count) {
    return null;
  }
  return (
    <motion.span
      key={count}
      role="img"
      aria-label={`${label} ${count}건`}
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 22 }}
      className="hold grid h-5 min-w-6 place-items-center px-1.5 text-xs font-bold text-on-accent tabular-nums max-lg:absolute max-lg:top-0 max-lg:-right-1 max-lg:min-w-5 max-lg:px-1 max-lg:text-[10px] lg:mr-5 lg:ml-auto"
    >
      {count > BADGE_MAX ? `${BADGE_MAX}+` : count}
    </motion.span>
  );
}

/** 밤벽 남색 왼쪽 메뉴. 1024px 이상은 글자까지, 768~1023px은 아이콘만 보인다. */
export function Rail({ me, pathname, pending, onLogout, onLogoutAll }: RailProps) {
  const [askAll, setAskAll] = useState(false);
  const pendingRequests = usePendingRequestCount();
  const openInquiries = useOpenInquiryCount();
  const reportTargets = useReportTargetCount();
  const badgeCount = (badge: AdminNavItem['badge']) =>
    badge === 'requests'
      ? pendingRequests.data
      : badge === 'inquiries'
        ? openInquiries.data
        : badge === 'reports'
          ? reportTargets.data
          : undefined;

  return (
    <aside className="on-rail bg-rail text-rail-text sticky top-0 flex h-dvh w-20 shrink-0 flex-col lg:w-64">
      <div className="flex items-center gap-3 px-7 pt-8 pb-10 max-lg:justify-center max-lg:px-0">
        <span aria-hidden className="hold block size-3.5 shrink-0" />
        <span className="font-bold tracking-tight max-lg:sr-only">벽헤는밤 운영</span>
      </div>

      <nav aria-label="운영 메뉴" className="flex-1 overflow-y-auto px-3 py-1.5">
        {ADMIN_NAV.map(({ group, items }) => (
          <div key={group || 'top'} className="mb-7">
            {group && (
              <p className="text-rail-muted px-3 pb-2 text-xs font-semibold max-lg:sr-only">
                {group}
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {items.map(({ href, label, icon: Icon, badge }) => {
                const current = isCurrent(href, pathname);
                const count = badgeCount(badge);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      title={label}
                      aria-current={current ? 'page' : undefined}
                      className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors max-lg:justify-center ${
                        current
                          ? 'bg-rail-text/8 text-rail-text'
                          : 'text-rail-muted hover:bg-rail-text/5 hover:text-rail-text'
                      }`}
                    >
                      <Icon aria-hidden size={20} weight={current ? 'fill' : 'regular'} />
                      {/* 배지가 있으면 배지 이름("승인 대기 3건")이 메뉴 이름이 된다. */}
                      <span aria-hidden={count ? true : undefined} className="max-lg:sr-only">
                        {label}
                      </span>
                      <NavBadge label={label} count={count} />
                      {current && (
                        // 지금 위치는 홀드 하나가 메뉴 사이를 미끄러져 옮겨 간다.
                        <motion.span
                          layoutId="rail-current"
                          aria-hidden
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="hold absolute inset-y-0 my-auto block size-2.5 max-lg:-left-1 lg:right-4"
                        />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-rail-muted/20 border-t px-3 pt-4 pb-6">
        <div className="flex items-center gap-3 px-3 pb-3 max-lg:justify-center max-lg:px-0">
          <span
            aria-hidden
            className="bg-rail-text/10 grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold"
          >
            {me.nickname.slice(0, 1)}
          </span>
          <div className="min-w-0 max-lg:sr-only">
            <p className="truncate text-sm font-semibold">{me.nickname}</p>
            <p className="text-rail-muted text-xs">운영진</p>
          </div>
        </div>
        <button
          type="button"
          title="로그아웃"
          aria-disabled={pending}
          onClick={pending ? undefined : onLogout}
          className={railButtonClass}
        >
          <SignOutIcon aria-hidden size={18} />
          <span className="max-lg:sr-only">로그아웃</span>
        </button>
        <button
          type="button"
          title="모든 기기에서 로그아웃"
          aria-disabled={pending}
          onClick={pending ? undefined : () => setAskAll(true)}
          className={railButtonClass}
        >
          <DevicesIcon aria-hidden size={18} />
          <span className="max-lg:sr-only">모든 기기에서 로그아웃</span>
        </button>
      </div>

      <ConfirmDialog
        open={askAll}
        title="모든 기기에서 로그아웃할까요?"
        description="이 브라우저를 포함해 관리자 웹에 로그인한 모든 곳에서 로그아웃돼요. 다시 쓰려면 앱에서 새 코드를 받아야 해요."
        confirmLabel="모두 로그아웃"
        tone="danger"
        pending={pending}
        onConfirm={onLogoutAll}
        onCancel={() => setAskAll(false)}
      />
    </aside>
  );
}
