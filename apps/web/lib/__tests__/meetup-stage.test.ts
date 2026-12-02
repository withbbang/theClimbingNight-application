import { meetupStage, STAGE_LABEL } from '@/lib/meetup-stage';

const meetup = {
  startsAt: '2026-11-24T10:00:00Z',
  endsAt: '2026-11-24T12:00:00Z',
  status: 'OPEN' as const,
};
const at = (iso: string) => Date.parse(iso);

it.each([
  ['2026-11-24T09:59:59.999Z', 'UPCOMING'],
  ['2026-11-24T10:00:00Z', 'ONGOING'],
  ['2026-11-24T11:59:59.999Z', 'ONGOING'],
  ['2026-11-24T12:00:00Z', 'ENDED'],
])('at %s the stage is %s', (now, stage) => {
  expect(meetupStage(meetup, at(now))).toBe(stage);
});

it('ends at the start when the end is unknown', () => {
  expect(meetupStage({ ...meetup, endsAt: null }, at('2026-11-24T10:00:00Z'))).toBe('ENDED');
});

it('is canceled whatever the time', () => {
  expect(meetupStage({ ...meetup, status: 'CANCELED' }, 0)).toBe('CANCELED');
});

it('labels follow the app', () => {
  expect(STAGE_LABEL.ONGOING).toBe('진행 중');
  expect(STAGE_LABEL.CANCELED).toBe('취소된 벙');
});
