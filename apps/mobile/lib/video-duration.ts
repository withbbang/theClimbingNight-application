/** 161,000ms → "2:41". 초는 반올림한다. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** 스크린 리더용. 161,000ms → "2분 41초". */
export function spokenDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const [m, s] = [Math.floor(seconds / 60), seconds % 60];
  return [m > 0 ? `${m}분` : '', s > 0 || m === 0 ? `${s}초` : ''].filter(Boolean).join(' ');
}
