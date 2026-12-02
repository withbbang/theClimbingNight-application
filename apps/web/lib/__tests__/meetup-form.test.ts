import {
  endsNextDay,
  toSchedule,
  toWriteRequest,
  validateMeetupForm,
  type MeetupFormValues,
} from '@/lib/meetup-form';

const values = (over: Partial<MeetupFormValues> = {}): MeetupFormValues => ({
  title: ' 금요 벙 ',
  placeName: '클라이밍장',
  date: '2026-12-05',
  startTime: '19:30',
  endTime: '21:30',
  capacity: '12',
  lateCancelHours: '24',
  participantsVisible: true,
  description: '',
  ...over,
});

it('accepts valid values', () => {
  expect(validateMeetupForm(values())).toEqual({});
});

it('reports each invalid field with the app wording', () => {
  const errors = validateMeetupForm(
    values({ title: ' ', placeName: '', capacity: '0', lateCancelHours: '169' }),
  );
  expect(errors).toEqual({
    title: '제목을 입력해 주세요.',
    placeName: '장소를 입력해 주세요.',
    capacity: '정원은 1명에서 500명까지예요.',
    lateCancelHours: '0시간에서 168시간까지예요.',
  });
  expect(validateMeetupForm(values({ capacity: '501' })).capacity).toBeDefined();
  expect(validateMeetupForm(values({ capacity: '1.5' })).capacity).toBeDefined();
  expect(validateMeetupForm(values({ lateCancelHours: '0' }))).toEqual({});
});

it('asks for times when empty', () => {
  const errors = validateMeetupForm(values({ startTime: '', endTime: '' }));
  expect(errors.startTime).toBe('시각을 골라 주세요.');
  expect(errors.endTime).toBe('시각을 골라 주세요.');
});

it('builds a Seoul-offset request and trims text', () => {
  expect(toWriteRequest(values({ description: '  ' }))).toEqual({
    title: '금요 벙',
    placeName: '클라이밍장',
    description: null,
    startsAt: '2026-12-05T19:30:00+09:00',
    endsAt: '2026-12-05T21:30:00+09:00',
    capacity: 12,
    lateCancelHours: 24,
    participantsVisible: true,
  });
  expect(toWriteRequest(values({ description: ' 메모 ' })).description).toBe('메모');
});

it('moves the end to the next day when it is earlier than the start', () => {
  const next = values({ startTime: '19:30', endTime: '01:00' });
  expect(endsNextDay(next)).toBe(true);
  expect(toWriteRequest(next).endsAt).toBe('2026-12-06T01:00:00+09:00');
});

it('treats equal times as exactly 24 hours', () => {
  const same = values({ startTime: '19:30', endTime: '19:30' });
  expect(endsNextDay(same)).toBe(true);
  const body = toWriteRequest(same);
  expect(Date.parse(body.endsAt) - Date.parse(body.startsAt)).toBe(24 * 60 * 60 * 1000);
});

it('splits ISO times into Seoul date and time', () => {
  expect(toSchedule('2026-12-05T10:30:00Z', '2026-12-05T16:00:00Z')).toEqual({
    date: '2026-12-05',
    startTime: '19:30',
    endTime: '01:00',
  });
  expect(toSchedule('2026-12-05T10:30:00Z', null).endTime).toBe('');
});
