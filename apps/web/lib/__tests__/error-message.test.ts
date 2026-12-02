import { ApiError } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';

it('explains a refused request instead of asking to log in', () => {
  expect(errorMessage(new ApiError('AUTH_REQUIRED', '로그인이 필요해요.', 401))).toBe(
    '이 화면에서 쓸 수 없는 요청이에요. 페이지를 새로 고친 뒤 다시 해 주세요.',
  );
});
