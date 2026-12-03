import type { Icon } from '@phosphor-icons/react';
import { AddressBookIcon } from '@phosphor-icons/react/dist/csr/AddressBook';
import { CalendarDotsIcon } from '@phosphor-icons/react/dist/csr/CalendarDots';
import { ChatCircleTextIcon } from '@phosphor-icons/react/dist/csr/ChatCircleText';
import { FlagIcon } from '@phosphor-icons/react/dist/csr/Flag';
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix';
import { ListChecksIcon } from '@phosphor-icons/react/dist/csr/ListChecks';
import { MegaphoneIcon } from '@phosphor-icons/react/dist/csr/Megaphone';
import { ShieldStarIcon } from '@phosphor-icons/react/dist/csr/ShieldStar';
import { UserCheckIcon } from '@phosphor-icons/react/dist/csr/UserCheck';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';
import { WarningOctagonIcon } from '@phosphor-icons/react/dist/csr/WarningOctagon';

export interface AdminNavItem {
  href: string;
  label: string;
  icon: Icon;
  /** 건수 배지. 처리할 일 요약에서 읽는다. */
  badge?: 'requests' | 'inquiries' | 'reports';
}

export interface AdminNavGroup {
  /** 빈 문자열이면 제목 없이 맨 위에 둔다. */
  group: string;
  items: AdminNavItem[];
}

/** 레일 메뉴. 06은 처리할 일만 두고, 07·08이 동호회원·운영 묶음을 더한다. */
export const ADMIN_NAV: AdminNavGroup[] = [
  { group: '', items: [{ href: '/admin', label: '처리할 일', icon: ListChecksIcon }] },
  {
    group: '동호회원',
    items: [
      { href: '/admin/members', label: '회원', icon: UsersThreeIcon },
      { href: '/admin/requests', label: '승인 대기', icon: UserCheckIcon, badge: 'requests' },
      { href: '/admin/roster', label: '명부', icon: AddressBookIcon },
      { href: '/admin/penalties', label: '블랙리스트', icon: WarningOctagonIcon },
    ],
  },
  {
    group: '운영',
    items: [
      { href: '/admin/meetups', label: '벙', icon: CalendarDotsIcon },
      { href: '/admin/notices', label: '공지', icon: MegaphoneIcon },
      { href: '/admin/inquiries', label: '문의', icon: ChatCircleTextIcon, badge: 'inquiries' },
      { href: '/admin/reports', label: '신고', icon: FlagIcon, badge: 'reports' },
      { href: '/admin/admins', label: '운영진', icon: ShieldStarIcon },
      { href: '/admin/settings', label: '앱 설정', icon: GearSixIcon },
    ],
  },
];

/** `/admin`은 정확히 같을 때만, 나머지는 아래 경로까지 지금 위치로 본다. */
export function isCurrent(href: string, pathname: string) {
  return href === '/admin'
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}
