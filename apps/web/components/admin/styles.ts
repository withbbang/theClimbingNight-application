// 관리자 화면의 버튼 모양. 레일(남색)과 본문(초크) 어디에 두어도 읽히게 만든다.
const base =
  'press inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold whitespace-nowrap disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

/** 주 작업. 홀드 노랑. */
export const adminButtonClass = `${base} bg-accent text-on-accent`;

/** 되돌리기 어려운 작업(강등, 자격 해제, 삭제). 글자는 위험색과 짝인 색이라 레일 안팎 모두 AA를 넘는다. */
export const adminDangerButtonClass = `${base} bg-danger text-on-danger`;

/** 보조 작업. 놓인 곳의 글자색을 따라 테두리와 눌림 색을 만든다. */
export const adminGhostButtonClass = `${base} border border-current/35 text-inherit hover:bg-current/10`;
