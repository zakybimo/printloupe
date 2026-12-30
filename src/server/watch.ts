import { watch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SETTLE_MS = 80;

/** Windows and macOS find a file whatever the case of its name, and report the name on disk. */
const nameOf = (path: string) => (process.platform === 'linux' ? basename(path) : basename(path).toLowerCase());

/** Watches the folders of its files, because many editors save by replacing the file. */
export class FileWatcher {
  private readonly folders = new Map<string, { watcher: FSWatcher; names: Set<string> }>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly onChange: () => void) {}

  add(fileUrls: Iterable<string>): void {
    for (const url of fileUrls) {
      try {
        this.addFile(fileURLToPath(url));
      } catch {
        // Pages often link to files that are not there. Those cannot be watched, and the page renders without them.
      }
    }
  }

  close(): void {
    clearTimeout(this.timer);
    for (const { watcher } of this.folders.values()) watcher.close();
    this.folders.clear();
  }

  private addFile(file: string): void {
    const folder = dirname(file);
    const known = this.folders.get(folder);
    if (known) {
      known.names.add(nameOf(file));
      return;
    }
    const names = new Set([nameOf(file)]);
    const watcher = watch(folder, (_, name) => {
      if (name !== null && !names.has(nameOf(name))) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(this.onChange, SETTLE_MS);
    });
    watcher.on('error', () => {
      watcher.close();
      this.folders.delete(folder);
    });
    this.folders.set(folder, { watcher, names });
  }
}
