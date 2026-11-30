import {
  addDays,
  addMonths,
  formatClock,
  formatDateTime,
  formatListTime,
  formatDay,
  formatRelative,
  formatTime,
  monthGrid,
  parseTime,
  toDateKey,
  todayKst,
  toIso,
} from '@/lib/kst';

it('uses the Seoul date, not the device date', () => {
  expect(todayKst(new Date('2026-11-24T14:59:59Z'))).toBe('2026-11-24');
  expect(todayKst(new Date('2026-11-24T15:00:00Z'))).toBe('2026-11-25');
});

it('formats in Seoul time', () => {
  jest.useFakeTimers({ now: new Date('2026-11-24T03:00:00Z') });
  expect(formatDateTime('2026-11-24T10:30:00Z')).toBe('11월 24일(화) 19:30');
  expect(formatTime('2026-11-23T15:05:00Z')).toBe('00:05');
  expect(formatDay('2026-11-01')).toBe('11월 1일(일)');
  expect(toDateKey('2026-12-31T15:00:00Z')).toBe('2027-01-01');
  jest.useRealTimers();
});

it('clamps month ends', () => {
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
});

it('builds full weeks from Sunday', () => {
  const grid = monthGrid('2026-11-24');
  expect(grid[0][0]).toBe('2026-11-01');
  expect(grid.at(-1)?.at(-1)).toBe('2026-12-05');
  expect(grid.every((week) => week.length === 7)).toBe(true);
});

it('adds no extra week when the month ends on Saturday', () => {
  expect(monthGrid('2026-10-05').at(-1)?.at(-1)).toBe('2026-10-31');
});

it('adds the year to dates of earlier years only', () => {
  expect(formatDay('2025-12-31', '2026-01-01')).toBe('2025년 12월 31일(수)');
  expect(formatDay('2026-01-01', '2026-01-01')).toBe('1월 1일(목)');
  expect(formatDay('2027-01-01', '2026-12-31')).toBe('1월 1일(금)');
});

it('decides the year by the Seoul date', () => {
  jest.useFakeTimers({ now: new Date('2026-12-31T15:00:00Z') });
  expect(formatDateTime('2026-12-31T14:59:00Z')).toBe('2026년 12월 31일(목) 23:59');
  expect(formatDateTime('2026-12-31T15:00:00Z')).toBe('1월 1일(금) 00:00');
  jest.useRealTimers();
});

it.each([
  ['1930', '19:30'],
  ['930', '09:30'],
  ['19:30', '19:30'],
  ['9:30', '09:30'],
  ['0000', '00:00'],
  ['2400', null],
  ['1260', null],
  ['19', null],
  ['', null],
  ['오후 7시', null],
])('parses %p to %p', (text, out) => expect(parseTime(text)).toBe(out));

it('reads the input as Seoul time', () => {
  expect(toIso('2026-11-25', '19:30')).toBe('2026-11-25T10:30:00.000Z');
  expect(toIso('2027-01-01', '00:00')).toBe('2026-12-31T15:00:00.000Z');
});

it('formats elapsed time and falls back to the Seoul date after a week', () => {
  const now = new Date('2026-11-26T03:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  expect(formatRelative(ago(59_999), now)).toBe('방금');
  expect(formatRelative(ago(60_000), now)).toBe('1분 전');
  expect(formatRelative(ago(3_600_000 - 1), now)).toBe('59분 전');
  expect(formatRelative(ago(3_600_000), now)).toBe('1시간 전');
  expect(formatRelative(ago(86_400_000), now)).toBe('1일 전');
  expect(formatRelative(ago(7 * 86_400_000 - 1), now)).toBe('6일 전');
  expect(formatRelative('2026-11-18T15:30:00Z', now)).toBe('11월 19일(목)');
  // 기기 시계가 조금 늦어도 미래로 적지 않는다.
  expect(formatRelative(ago(-5_000), now)).toBe('방금');
});

it('formats the clock with morning and afternoon at the noon and midnight edges', () => {
  expect(formatClock('2026-11-23T15:00:00Z')).toBe('오전 12:00');
  expect(formatClock('2026-11-24T02:59:00Z')).toBe('오전 11:59');
  expect(formatClock('2026-11-24T03:00:00Z')).toBe('오후 12:00');
  expect(formatClock('2026-11-24T14:59:00Z')).toBe('오후 11:59');
});

it('formats the conversation list time by day', () => {
  const now = new Date('2026-11-24T03:00:00Z'); // 서울 12:00
  expect(formatListTime('2026-11-24T06:12:00Z', now)).toBe('오후 3:12');
  expect(formatListTime('2026-11-23T15:05:00Z', now)).toBe('오전 12:05');
  expect(formatListTime('2026-11-24T02:59:00Z', now)).toBe('오전 11:59');
  expect(formatListTime('2026-11-23T14:59:00Z', now)).toBe('어제');
  expect(formatListTime('2026-11-22T14:59:00Z', now)).toBe('11월 22일');
  expect(formatListTime('2026-11-20T03:00:00Z', now)).toBe('11월 20일');
});
