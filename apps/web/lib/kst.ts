const OFFSET_MS = 9 * 60 * 60 * 1000;

/** 서울 날짜. 서울은 UTC+9 고정이라 기기 시간대와 Intl을 쓰지 않는다. */
export function formatDate(iso: string): string {
  const date = new Date(new Date(iso).getTime() + OFFSET_MS);
  return `${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

const pad = (value: number) => String(value).padStart(2, '0');

const toUtc = (key: string) => new Date(`${key}T00:00:00Z`);

const fromUtc = (date: Date) => date.toISOString().slice(0, 10);

/** 서울 날짜 'YYYY-MM-DD'. */
export function todayKst(now: Date = new Date()): string {
  return fromUtc(new Date(now.getTime() + OFFSET_MS));
}

export function addDays(key: string, days: number): string {
  return fromUtc(new Date(toUtc(key).getTime() + days * DAY_MS));
}

/** 앱의 `formatDateTime`과 같은 문자열. 지난해까지의 날에는 연도를 붙인다. 예: '11월 24일(화) 19:30'. */
export function formatDateTime(iso: string): string {
  const date = new Date(new Date(iso).getTime() + OFFSET_MS);
  const year = date.getUTCFullYear();
  const todayYear = Number(todayKst().slice(0, 4));
  const prefix = year < todayYear ? `${year}년 ` : '';
  const day = `${prefix}${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${WEEKDAYS[date.getUTCDay()]})`;
  return `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}
