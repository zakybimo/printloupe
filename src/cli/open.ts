import { spawn } from 'node:child_process';

export function openInBrowser(url: string): void {
  const [command, ...args]: [string, ...string[]] =
    process.platform === 'win32' ? ['cmd', '/c', 'start', '""', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
  // The URL is already printed, so a machine without a browser only loses the convenience.
  child.on('error', () => {});
  child.unref();
}
