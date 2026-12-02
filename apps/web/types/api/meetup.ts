export type MeetupStatus = 'OPEN' | 'CANCELED';

export interface MeetupSummaryResponse {
  id: number;
  title: string;
  placeName: string | null;
  startsAt: string;
  endsAt: string | null;
  capacity: number | null;
  confirmedCount: number;
  waitlistCount: number;
  status: MeetupStatus;
}
