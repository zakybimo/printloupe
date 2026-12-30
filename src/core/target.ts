import { statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { UserError } from './errors.js';

export interface Target {
  url: string;
  label: string;
  /** Absolute path when the target is a local file. */
  file: string | null;
}

export function resolveTarget(input: string, cwd = process.cwd()): Target {
  if (/^https?:\/\//i.test(input)) {
    const url = parseUrl(input);
    return { url: url.href, label: url.host + (url.pathname === '/' ? '' : url.pathname) + url.search, file: null };
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input) && !/^file:/i.test(input)) {
    throw new UserError(`Cannot open ${input}. Only http, https and local files are supported.`);
  }

  const file = /^file:/i.test(input) ? fileURLToPath(input) : resolve(cwd, input);
  const stats = statSync(file, { throwIfNoEntry: false });
  if (!stats) {
    const looksLikeHost = /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)(\/|$)/i.test(input) || /^localhost(\/|$)/i.test(input);
    throw new UserError(`No file at ${file}.${looksLikeHost ? ` Did you mean http://${input}?` : ''}`);
  }
  if (stats.isDirectory()) throw new UserError(`${file} is a folder. Point at an HTML file inside it.`);
  return { url: pathToFileURL(file).href, label: basename(file), file };
}

function parseUrl(input: string): URL {
  try {
    return new URL(input);
  } catch {
    throw new UserError(`${input} is not a valid URL.`);
  }
}
