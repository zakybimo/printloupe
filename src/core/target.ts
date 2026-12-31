import { statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { UserError } from './errors.js';

export interface Target {
  url: string;
  label: string;
  /** For reports, which get shared: without credentials, and without the folders a local file is stored in. */
  shown: string;
  /** Absolute path when the target is a local file. */
  file: string | null;
  /** Limits the local files and the documents the page can load, in frames as well. Without it there are no limits. */
  allows?: (url: string) => boolean;
}

export const isWebAddress = (input: string): boolean => /^https?:\/\//i.test(input);

/** The path a target names if it is not a web address. Does not look at the disk. */
export const localPath = (input: string, cwd: string): string => (/^file:/i.test(input) ? fileURLToPath(input) : resolve(cwd, input));

export function resolveTarget(input: string, cwd = process.cwd()): Target {
  if (isWebAddress(input)) {
    const url = parseUrl(input);
    const { href } = url;
    url.username = '';
    url.password = '';
    return { url: href, label: url.host + (url.pathname === '/' ? '' : url.pathname) + url.search, shown: url.href, file: null };
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input) && !/^file:/i.test(input)) {
    throw new UserError(`Cannot open ${withoutCredentials(input)}. Only http, https and local files are supported.`);
  }

  const file = localPath(input, cwd);
  const stats = statSync(file, { throwIfNoEntry: false });
  if (!stats) {
    const looksLikeHost = /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)(\/|$)/i.test(input) || /^localhost(\/|$)/i.test(input);
    throw new UserError(`No file at ${file}.${looksLikeHost ? ` Did you mean http://${input}?` : ''}`);
  }
  if (stats.isDirectory()) throw new UserError(`${file} is a folder. Point at an HTML file inside it.`);
  return { url: pathToFileURL(file).href, label: basename(file), shown: shownPath(file, cwd), file };
}

function shownPath(file: string, cwd: string): string {
  const path = relative(cwd, file);
  return path.startsWith('..') || isAbsolute(path) ? basename(file) : path.split(sep).join('/');
}

function parseUrl(input: string): URL {
  try {
    return new URL(input);
  } catch {
    throw new UserError(`${withoutCredentials(input)} is not a valid URL.`);
  }
}

const withoutCredentials = (input: string) => input.replace(/\/\/.*@/, '//');
