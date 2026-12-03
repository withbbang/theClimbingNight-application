import { useRef } from 'react';

import { ApplicationTable } from '@/components/admin/meetups/ApplicationTable';
import { ok, type Reply } from '@/test-utils/server';
import type { MeetupStage } from '@/lib/meetup-stage';
import type {
  MeetupApplicationAdminResponse,
  MeetupDetailResponse,
  MeetupResponse,
} from '@/types/api/meetup';

export const meetup = (over: Partial<MeetupResponse> = {}): MeetupResponse => ({
  id: 7,
  title: '금요 벙',
  description: '첫 줄\n둘째 줄',
  placeName: '클라이밍장',
  startsAt: '2099-12-05T10:30:00Z',
  endsAt: '2099-12-05T12:30:00Z',
  capacity: 12,
  lateCancelHours: 24,
  participantsVisible: true,
  status: 'OPEN',
  canceledAt: null,
  host: null,
  ...over,
});

export const detail = (over: Partial<MeetupResponse> = {}): Reply =>
  ok({
    meetup: meetup(over),
    confirmedCount: 2,
    waitlistCount: 1,
    my: null,
    participants: null,
  } satisfies MeetupDetailResponse);

export const application = (
  id: number,
  over: Partial<MeetupApplicationAdminResponse> = {},
): MeetupApplicationAdminResponse => ({
  id,
  rosterMemberId: id + 100,
  somoimNickname: `소모임${id}`,
  userId: null,
  status: 'CONFIRMED',
  appliedAt: '2099-12-01T00:00:00Z',
  confirmedAt: '2099-12-01T00:00:00Z',
  canceledAt: null,
  lateCancel: false,
  cancelReason: null,
  attendanceId: null,
  attendanceResult: null,
  lateCancelPenalized: false,
  penaltyTotal: 0,
  penaltyRecent: 0,
  ...over,
});

/** 벙 제목(h1)과 신청자 표. 제목이 returnFocus 대상이다. */
export function TableHarness({ stage }: { stage: MeetupStage }) {
  const ref = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h1 ref={ref} tabIndex={-1}>
        금요 벙
      </h1>
      <ApplicationTable meetupId={7} stage={stage} returnFocus={() => ref.current} />
    </>
  );
}

/** 끝나지 않는 요청. 끝에 resolve로 풀어 준다. */
export function holdFetch(match: string) {
  const base = globalThis.fetch;
  let release: (response: Response) => void = () => undefined;
  globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes(match)
      ? new Promise<Response>((resolve) => {
          release = resolve;
        })
      : base(input, init),
  ) as typeof fetch;
  return { release: () => release(new Response(JSON.stringify({ success: true, data: null }))) };
}
