import { addDays, formatDate, formatDateTime, todayKst } from '@/lib/kst';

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
