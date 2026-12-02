import { ApiError, isAuthRequired } from '@/lib/api-error';

export function errorMessage(error: unknown): string {
  // 401은 AdminShell이 세션을 확인해 끝났으면 로그인으로 보낸다. 여기까지 온 401은 세션이 살아 있는데 거절된 요청이다.
  // 공개 페이지는 401을 받지 않으므로(@PublicApi가 무효 쿠키를 무시) 이 문구의 영향이 없다.
  if (isAuthRequired(error)) {
    return '이 화면에서 쓸 수 없는 요청이에요. 페이지를 새로 고친 뒤 다시 해 주세요.';
  }
  return error instanceof ApiError
    ? error.message
    : '문제가 생겼습니다. 잠시 후 다시 시도해 주세요.';
}
