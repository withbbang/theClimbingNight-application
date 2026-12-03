export interface ApiFieldError {
  field: string;
  reason: string;
}

export class ApiError extends Error {
  readonly name = 'ApiError';

  constructor(
    readonly code: string,
    message: string,
    /** HTTP 상태. 응답을 받지 못했으면 0. */
    readonly status: number,
    /** 400 COMMON_VALIDATION_FAILED의 입력별 사유. */
    readonly fields: ApiFieldError[] = [],
  ) {
    super(message);
  }
}

export function networkError() {
  return new ApiError('CLIENT_NETWORK', '네트워크 연결을 확인한 뒤 다시 시도해 주세요.', 0);
}

export function timeoutError() {
  return new ApiError('CLIENT_TIMEOUT', '응답이 늦어지고 있습니다. 잠시 후 다시 확인해 주세요.', 0);
}

export function badResponseError(status: number) {
  return new ApiError(
    'CLIENT_BAD_RESPONSE',
    '서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.',
    status,
  );
}

export function isNotFound(error: unknown) {
  return error instanceof ApiError && error.code === 'COMMON_NOT_FOUND';
}

export function isAuthRequired(error: unknown) {
  return error instanceof ApiError && error.status === 401 && error.code === 'AUTH_REQUIRED';
}

export function isForbidden(error: unknown) {
  return error instanceof ApiError && error.status === 403 && error.code === 'AUTH_FORBIDDEN';
}
