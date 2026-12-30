import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { resolveTarget } from '../../src/core/target.js';

test('an http URL passes through', () => {
  expect(resolveTarget('http://localhost:3000/invoice?id=1')).toEqual({
    url: 'http://localhost:3000/invoice?id=1',
    label: 'localhost:3000/invoice?id=1',
    shown: 'http://localhost:3000/invoice?id=1',
    file: null,
  });
});

test('a path with spaces and a hash sign becomes an escaped file URL', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'print loupe '));
  const file = join(dir, 'invoice #1.html');
  await writeFile(file, '<p>x');
  expect(resolveTarget('invoice #1.html', dir)).toEqual({ url: pathToFileURL(file).href, label: 'invoice #1.html', shown: 'invoice #1.html', file });
  expect(resolveTarget(pathToFileURL(file).href).file).toBe(file);
});

test('credentials stay in the address and out of everything that is shown', () => {
  const target = resolveTarget('https://robin:hunter2@example.com/a?b=1');
  expect(target.url).toBe('https://robin:hunter2@example.com/a?b=1');
  expect([target.shown, target.label]).toEqual(['https://example.com/a?b=1', 'example.com/a?b=1']);
  for (const input of ['ftp://robin:hunter2@example.com/', 'https://robin:hunter2@exa mple/', 'https://robin:a/hunter2@example.com/']) {
    expect(() => resolveTarget(input)).toThrow(/^(?!.*hunter2)/);
  }
});

test('a file is shown relative to the working folder, or by name when it is elsewhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'printloupe-shown-'));
  await mkdir(join(dir, 'pages'));
  await writeFile(join(dir, 'pages', 'a.html'), '<p>x');
  expect(resolveTarget('pages/a.html', dir).shown).toBe('pages/a.html');
  expect(resolveTarget(join(dir, 'pages', 'a.html'), join(dir, 'pages', '..', 'other')).shown).toBe('a.html');
});

test('a missing file is a clear error', () => {
  expect(() => resolveTarget('nope.html', tmpdir())).toThrow(/^No file at .*nope\.html/);
});

test('a directory is a clear error', () => {
  expect(() => resolveTarget('.', tmpdir())).toThrow('is a folder. Point at an HTML file inside it.');
});

test('a bare host is probably a URL without its scheme', () => {
  expect(() => resolveTarget('localhost:3000', tmpdir())).toThrow('Did you mean http://localhost:3000?');
});

test('other schemes are refused', () => {
  expect(() => resolveTarget('ftp://example.com/a.html')).toThrow('Only http, https and local files');
});
