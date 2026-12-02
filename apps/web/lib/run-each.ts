import { isAuthRequired } from '@/lib/api-error';

export interface RunEachResult<T> {
  done: T[];
  failed: { item: T; error: unknown }[];
}

/**
 * 여러 건을 하나씩 차례로 보낸다. 동시에 보내면 같은 행 잠금(예: 운영진 수 확인)을 두고 서로 기다린다.
 * 하나가 실패해도 나머지는 계속하고, 무엇이 됐고 무엇이 안 됐는지 돌려준다. 거부하지 않는다.
 * 401(로그인 필요)을 받으면 나머지도 같은 이유로 안 될 테니 멈추고, 남은 항목을 그 오류로 실패에 넣는다.
 */
export async function runEach<T>(
  items: T[],
  fn: (item: T) => Promise<unknown>,
): Promise<RunEachResult<T>> {
  const result: RunEachResult<T> = { done: [], failed: [] };
  for (const [index, item] of items.entries()) {
    try {
      await fn(item);
      result.done.push(item);
    } catch (error) {
      if (isAuthRequired(error)) {
        result.failed.push(...items.slice(index).map((rest) => ({ item: rest, error })));
        break;
      }
      result.failed.push({ item, error });
    }
  }
  return result;
}
