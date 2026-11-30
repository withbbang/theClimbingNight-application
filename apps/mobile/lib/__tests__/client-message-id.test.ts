import { newClientMessageId } from '@/lib/client-message-id';

it('makes 1000 distinct UUID v4 strings', () => {
  const ids = Array.from({ length: 1000 }, newClientMessageId);

  for (const id of ids) {
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
  expect(new Set(ids).size).toBe(1000);
});
