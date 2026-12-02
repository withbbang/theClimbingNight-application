import { ApiError } from '@/lib/api-error';
import { runEach } from '@/lib/run-each';

it('runs one at a time and keeps going after a failure', async () => {
  // given
  let running = 0;
  let maxRunning = 0;
  const started: number[] = [];
  const work = async (item: number) => {
    started.push(item);
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    if (item === 2) {
      throw new Error('거절');
    }
  };

  // when
  const result = await runEach([1, 2, 3], work);

  // then
  expect(started).toEqual([1, 2, 3]);
  expect(maxRunning).toBe(1);
  expect(result.done).toEqual([1, 3]);
  expect(result.failed).toHaveLength(1);
  expect(result.failed[0].item).toBe(2);
  expect(result.failed[0].error).toEqual(new Error('거절'));
});

it('stops at the first 401 and marks the rest as failed with it', async () => {
  // given
  const expired = new ApiError('AUTH_REQUIRED', '로그인이 필요해요.', 401);
  const started: number[] = [];
  const work = async (item: number) => {
    started.push(item);
    if (item === 2) {
      throw expired;
    }
  };

  // when
  const result = await runEach([1, 2, 3, 4], work);

  // then
  expect(started).toEqual([1, 2]);
  expect(result.done).toEqual([1]);
  expect(result.failed.map((f) => f.item)).toEqual([2, 3, 4]);
  expect(result.failed.every((f) => f.error === expired)).toBe(true);
});
