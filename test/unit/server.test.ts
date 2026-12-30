import { expect, test } from 'vitest';
import { trustedOrigin } from '../../src/server/server.js';

test('port 80 is left out of the Host header, as browsers do', () => {
  expect(trustedOrigin('127.0.0.1', 80)).toBe('http://127.0.0.1');
  expect(trustedOrigin('localhost', 80)).toBe('http://localhost');
  expect(trustedOrigin('127.0.0.1:80', 80)).toBe('http://127.0.0.1');
  expect(trustedOrigin('evil.example', 80)).toBeNull();
});

test('any other port has to be named', () => {
  expect(trustedOrigin('localhost:4747', 4747)).toBe('http://localhost:4747');
  for (const host of [undefined, 'localhost', '127.0.0.1:80', 'evil.example:4747', '127.0.0.1:4747@evil.example']) expect(trustedOrigin(host, 4747)).toBeNull();
});
