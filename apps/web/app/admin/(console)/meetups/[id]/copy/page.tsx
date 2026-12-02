import type { Metadata } from 'next';

import { MeetupCopyForm } from '@/components/admin/meetups/MeetupCopyForm';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '벙 복제' };

export default async function AdminMeetupCopyPage({
  params,
}: PageProps<'/admin/meetups/[id]/copy'>) {
  const { id } = await params;
  return <MeetupCopyForm meetupId={parseId(id)} />;
}
