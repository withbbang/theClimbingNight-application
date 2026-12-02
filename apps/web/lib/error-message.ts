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

/** 만드는 요청이 응답 없이 끝났을 수 있다. 다시 보내면 둘이 되므로 목록을 먼저 확인하게 한다. */
export function createErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.code === 'CLIENT_TIMEOUT' || error.code === 'CLIENT_NETWORK')
  ) {
    return '이미 올라갔을 수 있어요. 목록을 새로고침해 확인한 뒤 다시 해 주세요.';
  }
  return errorMessage(error);
}
