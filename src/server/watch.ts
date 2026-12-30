import { watch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';

const SETTLE_MS = 80;

/**
 * Reports changes to individual files. It watches their folders, because many editors save by
 * replacing the file, which ends a watch on the file itself.
 */
export class FileWatcher {
  private readonly folders = new Map<string, { watcher: FSWatcher; names: Set<string> }>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly onChange: () => void) {}

  add(files: Iterable<string>): void {
    for (const file of files) {
      const folder = dirname(file);
      const known = this.folders.get(folder);
      if (known) {
        known.names.add(basename(file));
        continue;
      }
      const names = new Set([basename(file)]);
      const watcher = watch(folder, (_, name) => {
        if (name !== null && !names.has(name)) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(this.onChange, SETTLE_MS);
      });
      watcher.on('error', () => this.folders.delete(folder));
      this.folders.set(folder, { watcher, names });
    }
  }

  close(): void {
    clearTimeout(this.timer);
    for (const { watcher } of this.folders.values()) watcher.close();
    this.folders.clear();
  }
}
