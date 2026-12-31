import { expect, test } from 'vitest';
import { SharedSession } from '../../src/mcp/serve.js';

test('one browser serves every call, and a browser that died is replaced', async () => {
  const shared = new SharedSession({});
  const [a, b] = await Promise.all([shared.get(), shared.get()]);
  expect(a).toBe(b);
  await a.close();
  const next = await shared.get();
  expect(next).not.toBe(a);
  expect(next.connected).toBe(true);
  await shared.close();
  expect(next.connected).toBe(false);
});

test('a failed start is not remembered', async () => {
  const shared = new SharedSession({ browser: 'gone.exe' });
  await expect(shared.get()).rejects.toThrow('gone.exe');
  await expect(shared.get()).rejects.toThrow('gone.exe');
  await shared.close();
});
