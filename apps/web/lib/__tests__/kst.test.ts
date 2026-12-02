import {
  addDays,
  addMonths,
  currentMonthKst,
  formatDate,
  formatDateTime,
  isoToKst,
  kstToIso,
  monthRange,
  todayKst,
} from '@/lib/kst';

it('uses the Seoul date', () => {
  expect(formatDate('2026-12-31T14:59:59Z')).toBe('2026년 12월 31일');
  expect(formatDate('2026-12-31T15:00:00Z')).toBe('2027년 1월 1일');
});

it('reads an offset time', () => {
  expect(formatDate('2026-11-24T00:30:00+09:00')).toBe('2026년 11월 24일');
});

describe('date keys', () => {
  afterEach(() => vi.useRealTimers());

  it('todayKst uses Seoul date at 23:30 UTC', () => {
    expect(todayKst(new Date('2026-12-01T15:30:00Z'))).toBe('2026-12-02');
    expect(todayKst(new Date('2026-12-01T14:59:00Z'))).toBe('2026-12-01');
  });

  it('addDays crosses months', () => {
    expect(addDays('2026-12-02', -7)).toBe('2026-11-25');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
  });

  it('formatDateTime matches the app strings', () => {
    vi.useFakeTimers({ now: new Date('2026-11-24T03:00:00Z') });
    expect(formatDateTime('2026-11-24T10:30:00Z')).toBe('11월 24일(화) 19:30');
    vi.setSystemTime(new Date('2026-12-31T15:00:00Z'));
    expect(formatDateTime('2026-12-31T14:59:00Z')).toBe('2026년 12월 31일(목) 23:59');
    expect(formatDateTime('2026-12-31T15:00:00Z')).toBe('1월 1일(금) 00:00');
  });
});

describe('Seoul wall-clock helpers', () => {
  it('kstToIso writes the Seoul offset whatever the device zone', () => {
    expect(kstToIso('2026-12-05', '19:30')).toBe('2026-12-05T19:30:00+09:00');
  });

  it('isoToKst reads Seoul date and time', () => {
    expect(isoToKst('2026-12-05T10:30:00Z')).toEqual({ date: '2026-12-05', time: '19:30' });
    expect(isoToKst('2026-12-05T16:00:00Z')).toEqual({ date: '2026-12-06', time: '01:00' });
  });

  it('monthRange covers the whole month', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('addMonths crosses years both ways', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
  });

  it('currentMonthKst follows the Seoul date', () => {
    expect(currentMonthKst(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01');
    expect(currentMonthKst(new Date('2026-12-31T14:59:00Z'))).toBe('2026-12');
  });
});
