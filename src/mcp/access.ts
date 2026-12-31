import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError } from '../core/errors.js';
import { resolveTarget, type Target } from '../core/target.js';

export interface AccessOptions {
  /** Only files in this folder can be opened. */
  root: string;
  /** Allows pages that are not on this computer. */
  remote: boolean;
}

export interface Access {
  root: string;
  /** Resolves what a model asked for, or throws when it may not be opened. */
  target(input: string): Target;
}

/** Decides what a model may open, because the text it reads can talk it into opening anything. */
export function createAccess({ root: folder, remote }: AccessOptions): Access {
  const root = resolve(folder);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new UserError(`${root} is not a folder.`);
  const realRoot = realpathSync(root);

  const named = (file: string) => inside(root, file) || inside(realRoot, file);
  // A link inside the root can lead out of it. A missing file is left for the browser to report.
  const contained = (file: string) => named(file) && (!existsSync(file) || inside(realRoot, realpathSync(file)));

  const allows = (address: string): boolean => {
    try {
      const url = new URL(address);
      if (url.protocol === 'file:') return contained(fileURLToPath(url));
      return /^https?:$/.test(url.protocol) && (remote || isLoopback(url.hostname));
    } catch {
      return false;
    }
  };

  return {
    root,
    target(input) {
      const outside = new UserError(`${input} is outside the folder this server may read. Start it with --root <folder> to choose another one.`);
      const web = /^https?:\/\//i.test(input);
      // Before anything touches the disk: looking up a network path already contacts its server.
      if (!web && !named(/^file:/i.test(input) ? fileURLToPath(input) : resolve(root, input))) throw outside;
      const target = resolveTarget(input, root);
      if (target.file && !contained(target.file)) throw outside;
      if (web && !allows(target.url)) {
        throw new UserError(`${target.shown} is not on this computer. Start the server with --allow-remote to check pages on other hosts.`);
      }
      return { ...target, allows };
    },
  };
}

function inside(folder: string, file: string): boolean {
  const path = relative(folder, file);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || /^127(\.\d+){3}$/.test(hostname) || hostname === '[::1]' || hostname === '0.0.0.0';
}
