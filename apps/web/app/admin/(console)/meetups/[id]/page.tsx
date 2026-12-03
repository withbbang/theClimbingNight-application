import type { Metadata } from 'next';

import { MeetupDetail } from '@/components/admin/meetups/MeetupDetail';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '벙' };

export default async function AdminMeetupPage({ params }: PageProps<'/admin/meetups/[id]'>) {
  const { id } = await params;
  return <MeetupDetail meetupId={parseId(id)} />;
}
