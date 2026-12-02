import type { Metadata } from 'next';

import { MeetupForm } from '@/components/admin/meetups/MeetupForm';
import { parseId } from '@/lib/parse-id';

export const metadata: Metadata = { title: '벙 수정' };

export default async function AdminMeetupEditPage({
  params,
}: PageProps<'/admin/meetups/[id]/edit'>) {
  const { id } = await params;
  return <MeetupForm meetupId={parseId(id)} />;
}
