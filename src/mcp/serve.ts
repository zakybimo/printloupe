import { resolve } from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { McpCommand } from '../cli/args.js';
import type { Io } from '../cli/main.js';
import { Session, type SessionOptions } from '../session.js';
import { createAccess } from './access.js';
import { createMcpServer } from './server.js';

/** Starts the browser when it is first needed, and again if it has died since. */
export class SharedSession {
  private current: Promise<Session> | null = null;

  constructor(private readonly options: SessionOptions) {}

  async get(): Promise<Session> {
    const starting = (this.current ??= Session.start(this.options));
    try {
      const session = await starting;
      if (session.connected) return session;
    } catch (error) {
      this.forget(starting);
      throw error;
    }
    this.forget(starting);
    return this.get();
  }

  async close(): Promise<void> {
    const session = await this.current?.catch(() => null);
    await session?.close();
  }

  private forget(session: Promise<Session>): void {
    if (this.current === session) this.current = null;
  }
}

/** Speaks MCP on stdin and stdout until the client leaves or the signal aborts. Only the protocol may write to stdout. */
export async function serveMcp(command: McpCommand, io: Io): Promise<void> {
  const access = createAccess({ root: resolve(io.cwd, command.root), remote: command.remote });
  const shared = new SharedSession(command);
  const stopped = Promise.withResolvers<void>();
  const handle = serveStdio(() => {
    const server = createMcpServer({ access, session: () => shared.get() });
    server.server.onclose = () => stopped.resolve();
    return server;
  });
  process.stdin.once('end', () => stopped.resolve());
  if (io.signal?.aborted) stopped.resolve();
  io.signal?.addEventListener('abort', () => stopped.resolve(), { once: true });
  io.err(`printloupe MCP server, waiting for a client on stdin. Files: ${access.root}. Pages: ${command.remote ? 'any host' : 'this computer only'}.\n`);

  await stopped.promise;
  await handle.close();
  await shared.close();
}
