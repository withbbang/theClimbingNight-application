export interface RunEachResult<T> {
  done: T[];
  failed: { item: T; error: unknown }[];
}

/**
 * 여러 건을 하나씩 차례로 보낸다. 동시에 보내면 같은 행 잠금(예: 운영진 수 확인)을 두고 서로 기다린다.
 * 하나가 실패해도 나머지는 계속하고, 무엇이 됐고 무엇이 안 됐는지 돌려준다. 거부하지 않는다.
 */
export async function runEach<T>(
  items: T[],
  fn: (item: T) => Promise<unknown>,
): Promise<RunEachResult<T>> {
  const result: RunEachResult<T> = { done: [], failed: [] };
  for (const item of items) {
    try {
      await fn(item);
      result.done.push(item);
    } catch (error) {
      result.failed.push({ item, error });
    }
  }
  return result;
}
