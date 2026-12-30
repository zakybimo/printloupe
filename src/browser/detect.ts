import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { UserError } from '../core/errors.js';

export interface BrowserChoice {
  name: string;
  path: string;
}

export interface BrowserSearch {
  explicit?: string | undefined;
  cacheDir: string | null;
  /** The build this version of playwright-core was made for. */
  preferredRevision: string | null;
  systemPaths: BrowserChoice[];
}

const EXECUTABLES = [
  'chrome-headless-shell.exe',
  'chrome-headless-shell',
  'headless_shell.exe',
  'headless_shell',
  'chrome.exe',
  'chrome',
  'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'Chromium.app/Contents/MacOS/Chromium',
];

export function findBrowser(search: BrowserSearch): BrowserChoice {
  if (search.explicit) {
    if (!isFile(search.explicit)) throw new UserError(`No browser at ${search.explicit}. Check --browser or PRINTLOUPE_BROWSER.`);
    return { name: 'Custom browser', path: search.explicit };
  }
  const found = findPlaywrightBuild(search) ?? search.systemPaths.find(({ path }) => isFile(path));
  if (found) return found;
  const places = [search.cacheDir, ...search.systemPaths.map(({ path }) => path)].filter(Boolean);
  throw new UserError(
    `No Chromium browser found. Run "npx playwright install chromium", or pass --browser <path>.\nLooked in:\n${places.map((place) => `  ${place}`).join('\n')}`,
  );
}

export function defaultSearch(explicit = process.env.PRINTLOUPE_BROWSER): BrowserSearch {
  return {
    explicit,
    cacheDir: playwrightCache(),
    preferredRevision: /chromium(?:_headless_shell)?-(\d+)/.exec(chromium.executablePath())?.[1] ?? null,
    systemPaths: systemBrowsers(),
  };
}

function findPlaywrightBuild({ cacheDir, preferredRevision }: BrowserSearch): BrowserChoice | null {
  if (!cacheDir) return null;
  const builds = list(cacheDir).flatMap((name) => {
    const match = /^chromium(_headless_shell)?-(\d+)$/.exec(name);
    return match ? [{ name, shell: Boolean(match[1]), revision: match[2]! }] : [];
  });
  builds.sort(
    (a, b) =>
      Number(b.revision === preferredRevision) - Number(a.revision === preferredRevision) ||
      Number(b.revision) - Number(a.revision) ||
      Number(b.shell) - Number(a.shell),
  );
  for (const build of builds) {
    const folder = join(cacheDir, build.name);
    for (const platform of list(folder)) {
      const path = EXECUTABLES.map((file) => join(folder, platform, file)).find(isFile);
      if (path) return { name: `Playwright Chromium ${build.revision}`, path };
    }
  }
  return null;
}

function playwrightCache(): string | null {
  const custom = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (custom && custom !== '0') return custom;
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Caches', 'ms-playwright');
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright');
}

function systemBrowsers(): BrowserChoice[] {
  const chrome = 'Google Chrome';
  const edge = 'Microsoft Edge';
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter((root) => root !== undefined);
    return [
      ...roots.map((root) => ({ name: chrome, path: join(root, 'Google', 'Chrome', 'Application', 'chrome.exe') })),
      ...roots.map((root) => ({ name: edge, path: join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe') })),
    ];
  }
  if (process.platform === 'darwin') {
    return [chrome, 'Chromium', edge].map((name) => ({ name, path: `/Applications/${name}.app/Contents/MacOS/${name}` }));
  }
  return [
    { name: chrome, path: '/usr/bin/google-chrome' },
    { name: chrome, path: '/opt/google/chrome/chrome' },
    { name: 'Chromium', path: '/usr/bin/chromium' },
    { name: 'Chromium', path: '/usr/bin/chromium-browser' },
    { name: 'Chromium', path: '/snap/bin/chromium' },
    { name: edge, path: '/usr/bin/microsoft-edge' },
  ];
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    // Missing, unreadable, or below something that is not a folder. None of those can be started.
    return false;
  }
}

function list(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
