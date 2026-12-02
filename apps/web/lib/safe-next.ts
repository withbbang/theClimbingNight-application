const FALLBACK = '/admin';

/**
 * 로그인 뒤 돌아갈 경로. /admin 아래의 같은 사이트 경로만 받고, 아니면 /admin으로 보낸다.
 * `/admin`, `/admin/...`, `/admin?...`만 /admin 경로로 본다(`/admin.evil`, `/administrator`는 아님).
 */
export function safeNext(next: string | null): string {
  if (!next) {
    return FALLBACK;
  }
  // 공백·제어 문자와 역슬래시는 브라우저가 `/`로 바꿔 읽어 다른 사이트로 나갈 수 있다.
  if (/[\u0000- \u007f\\]/.test(next)) {
    return FALLBACK;
  }
  if (!/^\/admin(?:[/?]|$)/.test(next)) {
    return FALLBACK;
  }
  const path = next.split(/[?#]/, 1)[0];
  if (path.includes('//') || path.split('/').includes('..') || path.split('/').includes('.')) {
    return FALLBACK;
  }
  if (path === '/admin/login' || path.startsWith('/admin/login/')) {
    return FALLBACK;
  }
  // 퍼센트 인코딩된 점(%2e)도 브라우저는 점 경로로 읽는다.
  if (/%2e/i.test(path)) {
    return FALLBACK;
  }
  // 마지막 확인: 실제로 풀었을 때도 /admin 아래이고 같은 사이트여야 한다.
  const resolved = new URL(next, 'http://x');
  const resolvedPath = resolved.pathname;
  if (
    resolved.origin !== 'http://x' ||
    !(resolvedPath === '/admin' || resolvedPath.startsWith('/admin/')) ||
    resolvedPath === '/admin/login' ||
    resolvedPath.startsWith('/admin/login/')
  ) {
    return FALLBACK;
  }
  return next;
}
