import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, expect, test } from 'vitest';
import { createAccess } from '../../src/mcp/access.js';

let root: string;
let secret: string;
beforeAll(async () => {
  const base = await mkdtemp(join(tmpdir(), 'printloupe access '));
  root = join(base, 'project');
  secret = join(base, 'secret');
  await mkdir(join(root, 'pages'), { recursive: true });
  await mkdir(secret);
  await writeFile(join(root, 'pages', 'a.html'), '<p>x');
  await writeFile(join(root, '..notes.html'), '<p>x');
  await writeFile(join(secret, 'b.html'), '<p>x');
  // A junction, because Windows lets every user create one.
  await symlink(secret, join(root, 'linked'), 'junction');
});

const open = (input: string, remote = false) => createAccess({ root, remote }).target(input);

test('files inside the root open, by relative path, absolute path or file URL', () => {
  const file = join(root, 'pages', 'a.html');
  for (const input of ['pages/a.html', file, pathToFileURL(file).href]) {
    expect(open(input)).toMatchObject({ file, shown: 'pages/a.html' });
  }
  expect(open('..notes.html').shown).toBe('..notes.html');
});

test('files outside the root are refused, whether they exist or not', () => {
  const inputs = ['../secret/b.html', '../secret/nope.html', join(secret, 'b.html'), pathToFileURL(join(secret, 'b.html')).href, 'linked/b.html'];
  for (const input of inputs) expect(() => open(input), input).toThrow('--root');
});

test('a missing file inside the root is reported as missing', () => {
  expect(() => open('pages/nope.html')).toThrow('No file at');
});

test.each(['http://localhost:3000/a', 'http://127.0.0.1/', 'http://127.8.0.1:81/', 'http://[::1]:3000/', 'http://0.0.0.0:8000/', 'https://app.localhost/', 'HTTP://LOCALHOST/'])(
  '%s is a page on this computer',
  (url) => {
    expect(open(url).file).toBeNull();
  },
);

test.each(['https://example.com/', 'http://localhost.example.com/', 'http://169.254.169.254/', 'http://localhost@example.com/', 'http://192.168.0.1/'])(
  '%s needs --allow-remote',
  (url) => {
    expect(() => open(url)).toThrow('--allow-remote');
    expect(open(url, true).file).toBeNull();
  },
);

test('a refused address does not repeat its credentials', () => {
  expect(() => open('https://robin:hunter2@example.com/')).toThrow(/^(?!.*hunter2)/);
});

test('the browser gets the same limits as the target', () => {
  const allows = open('pages/a.html').allows!;
  expect(allows(pathToFileURL(join(root, 'pages', 'print.css')).href)).toBe(true);
  expect(allows(pathToFileURL(join(secret, 'b.html')).href)).toBe(false);
  expect(allows(pathToFileURL(join(root, 'linked', 'b.html')).href)).toBe(false);
  expect(allows('http://localhost:3000/')).toBe(true);
  expect(allows('https://example.com/')).toBe(false);
  expect(allows('not a url')).toBe(false);
});

test('the root has to be a folder', () => {
  expect(() => createAccess({ root: join(root, 'nope'), remote: false })).toThrow('is not a folder');
  expect(() => createAccess({ root: join(root, 'pages', 'a.html'), remote: false })).toThrow('is not a folder');
});
