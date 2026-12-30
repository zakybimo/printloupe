import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { findBrowser } from '../../src/browser/detect.js';

let root: string;
const touch = async (...parts: string[]) => {
  const file = join(root, ...parts);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, '');
  return file;
};
const search = (extra = {}) => ({
  cacheDir: join(root, 'cache'),
  preferredRevision: '1260',
  systemPaths: [{ name: 'Google Chrome', path: join(root, 'chrome.exe') }, { name: 'Microsoft Edge', path: join(root, 'msedge.exe') }],
  ...extra,
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'printloupe-detect-'));
});

test('an explicit path wins over everything', async () => {
  await touch('cache', 'chromium-1260', 'chrome-win64', 'chrome.exe');
  const mine = await touch('my chrome.exe');
  expect(findBrowser(search({ explicit: mine }))).toEqual({ name: 'Custom browser', path: mine });
});

test('an explicit path that does not exist is an error, not a fallback', async () => {
  await touch('chrome.exe');
  expect(() => findBrowser(search({ explicit: join(root, 'gone.exe') }))).toThrow(/No browser at .*gone\.exe/);
});

test('the matching Playwright revision comes first', async () => {
  await touch('cache', 'chromium_headless_shell-1300', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
  const exact = await touch('cache', 'chromium-1260', 'chrome-linux64', 'chrome');
  expect(findBrowser(search())).toEqual({ name: 'Playwright Chromium 1260', path: exact });
});

test('otherwise the newest installed revision, compared as a number', async () => {
  await touch('cache', 'chromium-999', 'chrome-win64', 'chrome.exe');
  await touch('cache', 'chromium-1254', 'chrome-win64', 'chrome.exe');
  const shell = await touch('cache', 'chromium_headless_shell-1254', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
  await touch('cache', 'firefox-1589', 'firefox', 'firefox.exe');
  expect(findBrowser(search())).toEqual({ name: 'Playwright Chromium 1254', path: shell });
});

test('a half-deleted Playwright folder is skipped', async () => {
  await mkdir(join(root, 'cache', 'chromium-1260'), { recursive: true });
  const edge = await touch('msedge.exe');
  expect(findBrowser(search())).toEqual({ name: 'Microsoft Edge', path: edge });
});

test('files where a folder is expected are skipped', async () => {
  await touch('cache', 'chromium-1260');
  await touch('cache', 'chromium-1255', 'INSTALLATION_COMPLETE');
  const older = await touch('cache', 'chromium-1254', 'chrome-linux', 'chrome');
  await touch('cache', 'chromium-1254', 'INSTALLATION_COMPLETE');
  expect(findBrowser(search()).path).toBe(older);
});

test('a path that the system cannot look up is a missing browser, not a crash', () => {
  expect(() => findBrowser(search({ explicit: 'chrome\0.exe' }))).toThrow(/^No browser at/);
});

test('finds the macOS app bundle', async () => {
  const app = await touch('cache', 'chromium-1260', 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
  expect(findBrowser(search()).path).toBe(app);
});

test('nothing found lists where it looked and how to fix it', () => {
  expect(() => findBrowser(search())).toThrow(/npx playwright install chromium[\s\S]*cache[\s\S]*chrome\.exe[\s\S]*msedge\.exe/);
});
