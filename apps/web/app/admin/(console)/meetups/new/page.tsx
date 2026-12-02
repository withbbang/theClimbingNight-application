import type { Metadata } from 'next';

import { MeetupForm } from '@/components/admin/meetups/MeetupForm';

export const metadata: Metadata = { title: '새 벙' };

export default function AdminMeetupNewPage() {
  return <MeetupForm />;
}
