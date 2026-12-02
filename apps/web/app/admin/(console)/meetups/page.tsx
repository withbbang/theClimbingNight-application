import type { Metadata } from 'next';

import { MeetupList } from '@/components/admin/meetups/MeetupList';

export const metadata: Metadata = { title: '벙' };

export default function AdminMeetupsPage() {
  return <MeetupList />;
}
