import { spawn } from 'node:child_process';
import { win32 } from 'node:path';

export function openInBrowser(url: string): void {
  const [command, ...args] = openCommand(url, process.platform, process.env);
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
  // The URL is already printed, so a machine without a browser only loses the convenience.
  child.on('error', () => {});
  child.unref();
}

export function openCommand(url: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): [command: string, ...args: string[]] {
  if (platform === 'darwin') return ['open', url];
  if (platform !== 'win32') return ['xdg-open', url];
  // Windows looks for a bare "cmd" in the current folder first, and that folder may hold someone else's files.
  return [win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), '/d', '/c', 'start', '""', url];
}
