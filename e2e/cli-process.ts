import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

/** Runs the built CLI as a real process and waits for it to exit. */
export function runCli(args: string[], cwd = ROOT): Promise<{ code: number | null; out: string; err: string }> {
  const child = spawn(process.execPath, [BIN, ...args], { cwd });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (err += chunk));
  return new Promise((done) => child.on('close', (code) => done({ code, out, err })));
}

/** Starts a serving command and resolves once it prints its URL. */
export function startCli(args: string[], { cwd = ROOT, port = 0 } = {}): Promise<{ url: string; stop: () => Promise<void> }> {
  const child = spawn(process.execPath, [BIN, ...args, '--port', String(port)], { cwd });
  const closed = new Promise<void>((done) => child.on('close', () => done()));
  return new Promise((resolve, reject) => {
    let text = '';
    const read = (chunk: Buffer) => {
      text += chunk;
      const match = /http:\/\/127\.0\.0\.1:\d+\//.exec(text);
      if (match) resolve({ url: match[0], stop: () => (child.kill(), closed) });
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('close', () => reject(new Error(`The CLI exited early:\n${text}`)));
  });
}
