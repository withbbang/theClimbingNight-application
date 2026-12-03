import type { MeetupStatus } from '@/types/api/meetup';

export type MeetupStage = 'CANCELED' | 'UPCOMING' | 'ONGOING' | 'ENDED';

interface Schedule {
  startsAt: string;
  endsAt: string | null;
  status: MeetupStatus;
}

/** 앱 `meetupPhase`와 같은 규칙. 종료 시각이 없으면 시작 시각에 끝난다. */
export function meetupStage(meetup: Schedule, now: number = Date.now()): MeetupStage {
  if (meetup.status === 'CANCELED') {
    return 'CANCELED';
  }
  const start = Date.parse(meetup.startsAt);
  if (now < start) {
    return 'UPCOMING';
  }
  const end = meetup.endsAt === null ? start : Date.parse(meetup.endsAt);
  return now < end ? 'ONGOING' : 'ENDED';
}

/** 앱 벙 카드의 문구. 앱은 시작 전에는 표시를 달지 않는다. */
export const STAGE_LABEL: Record<MeetupStage, string> = {
  CANCELED: '취소된 벙',
  UPCOMING: '시작 전',
  ONGOING: '진행 중',
  ENDED: '끝난 벙',
};

/** 단계가 바뀌는 시각들(앱 `phaseBoundaries`와 같다). */
export function stageBoundaries({
  startsAt,
  endsAt,
}: Pick<Schedule, 'startsAt' | 'endsAt'>): number[] {
  return [startsAt, endsAt].flatMap((time) => (time === null ? [] : Date.parse(time)));
}
