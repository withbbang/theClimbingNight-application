import { addDays, isoToKst, kstToIso } from '@/lib/kst';
import type { MeetupWriteRequest } from '@/types/api/meetup';

export const MAX_CAPACITY = 500;
export const MAX_LATE_CANCEL_HOURS = 168;

/** 날짜 'YYYY-MM-DD'와 시각 'HH:MM'은 모두 서울 기준이다. */
export interface Schedule {
  date: string;
  startTime: string;
  endTime: string;
}

export interface MeetupFormValues extends Schedule {
  title: string;
  placeName: string;
  capacity: string;
  lateCancelHours: string;
  participantsVisible: boolean;
  description: string;
}

export type MeetupFormErrors = Partial<Record<keyof MeetupFormValues, string>>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ERROR = '시각을 골라 주세요.';

/** 시작·종료 시각을 서울 날짜와 시각으로 나눈다. 종료가 없으면 종료 시각은 비운다. */
export function toSchedule(startsAt: string, endsAt: string | null): Schedule {
  const start = isoToKst(startsAt);
  return {
    date: start.date,
    startTime: start.time,
    endTime: endsAt === null ? '' : isoToKst(endsAt).time,
  };
}

/** 종료가 시작보다 이르거나 같으면 다음 날이다. */
export function endsNextDay({ startTime, endTime }: Schedule): boolean {
  return TIME.test(startTime) && TIME.test(endTime) && endTime <= startTime;
}

export function scheduleErrors({ date, startTime, endTime }: Schedule): MeetupFormErrors {
  return {
    ...(DATE.test(date) ? {} : { date: '날짜를 골라 주세요.' }),
    ...(TIME.test(startTime) ? {} : { startTime: TIME_ERROR }),
    ...(TIME.test(endTime) ? {} : { endTime: TIME_ERROR }),
  };
}

/** 서울 시각으로 보낼 시작·종료. 입력이 모자라면 null. */
export function scheduleToIso(schedule: Schedule): { startsAt: string; endsAt: string } | null {
  if (Object.keys(scheduleErrors(schedule)).length > 0) {
    return null;
  }
  const endDate = endsNextDay(schedule) ? addDays(schedule.date, 1) : schedule.date;
  return {
    startsAt: kstToIso(schedule.date, schedule.startTime),
    endsAt: kstToIso(endDate, schedule.endTime),
  };
}

function parseInteger(text: string, min: number, max: number): number | null {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  return value >= min && value <= max ? value : null;
}

export function validateMeetupForm(values: MeetupFormValues): MeetupFormErrors {
  return {
    ...(values.title.trim() ? {} : { title: '제목을 입력해 주세요.' }),
    ...(values.placeName.trim() ? {} : { placeName: '장소를 입력해 주세요.' }),
    ...scheduleErrors(values),
    ...(parseInteger(values.capacity, 1, MAX_CAPACITY) === null
      ? { capacity: `정원은 1명에서 ${MAX_CAPACITY}명까지예요.` }
      : {}),
    ...(parseInteger(values.lateCancelHours, 0, MAX_LATE_CANCEL_HOURS) === null
      ? { lateCancelHours: `0시간에서 ${MAX_LATE_CANCEL_HOURS}시간까지예요.` }
      : {}),
  };
}

/** `validateMeetupForm`이 통과한 값만 넘긴다. */
export function toWriteRequest(values: MeetupFormValues): MeetupWriteRequest {
  const schedule = scheduleToIso(values);
  const capacity = parseInteger(values.capacity, 1, MAX_CAPACITY);
  const lateCancelHours = parseInteger(values.lateCancelHours, 0, MAX_LATE_CANCEL_HOURS);
  if (!schedule || capacity === null || lateCancelHours === null) {
    throw new Error('Invalid meetup form values');
  }
  return {
    title: values.title.trim(),
    placeName: values.placeName.trim(),
    description: values.description.trim() || null,
    ...schedule,
    capacity,
    lateCancelHours,
    participantsVisible: values.participantsVisible,
  };
}
