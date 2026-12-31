import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { expect, test } from '@playwright/test';
import { runCli } from './cli-process.js';

const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

test('mcp checks a sample over stdio', async () => {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp', '--root', 'samples'], stderr: 'pipe' }));
  const result = await client.callTool({ name: 'check_print', arguments: { target: 'invoice.html' } });
  expect(JSON.stringify(result.content)).toContain('trailing-blank-page');
  await client.close();
});

test('mcp exits by itself when the client goes away, also with a browser open', async () => {
  const child = spawn(process.execPath, [BIN, 'mcp', '--root', 'samples']);
  const closed = new Promise<number | null>((done) => child.on('close', done));
  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  let out = '';
  const answered = new Promise<void>((done) => child.stdout.on('data', (chunk) => (out += chunk).includes('"id":2') && done()));
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1' } } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/call', params: { name: 'check_print', arguments: { target: 'resume.html' } } });
  await answered;
  child.stdin.end();
  expect(await closed).toBe(0);
  // Anything else on stdout would break the protocol.
  for (const line of out.trim().split('\n')) expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
});

test('mcp explains a root that does not exist', async () => {
  const { code, out, err } = await runCli(['mcp', '--root', 'nope']);
  expect([code, out]).toEqual([2, '']);
  expect(err).toMatch(/^printloupe: .*nope is not a folder\.\n$/);
});
